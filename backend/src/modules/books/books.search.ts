import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma";

const MAX_TOKENS = 12;

/** Words that carry no meaning in a catalogue search ("books for upsc" → "upsc"). */
const STOPWORDS = new Set(["a", "an", "the", "of", "for", "and", "in", "on", "to", "by", "with", "book", "books"]);

/** Different ways customers and listings write the same phrase, folded into one token. */
const PHRASES: [RegExp, string][] = [
  [/\bprevious years?( question)?( papers?)?\b/g, "pyq"],
  [/\bup pcs\b/g, "uppcs"],
  [/\bup psc\b/g, "uppsc"],
];

/** Tokens that should also match these other spellings (each is matched as a word prefix). */
const SYNONYMS: Record<string, string[]> = {
  pyq:         ["previous year"],
  uppcs:       ["uppsc", "up pcs", "up psc"],
  uppsc:       ["uppcs", "up pcs", "up psc"],
  prelim:      ["pre ", "preliminary"],
  preliminary: ["prelim", "pre "],
  cse:         ["civil service"],
  copy:        ["copies"],
  diary:       ["dairy", "daires", "diaries"], // the catalogue itself uses these spellings
  dairy:       ["diary", "daires", "diaries"],
};

/** Must stay equivalent to `normalized()` below, which does the same in SQL. */
const normalize = (s: string) =>
  s.toLowerCase().replace(/['’\u2060]/g, "").replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();

const singular = (w: string) => (/^[a-z]{4,}s$/.test(w) && !w.endsWith("ss") ? w.slice(0, -1) : w);

const tokenize = (query: string): string[] => {
  let q = normalize(query);
  for (const [pattern, token] of PHRASES) q = q.replace(pattern, token);
  const words      = q.split(" ").filter(Boolean);
  const meaningful = words.filter((w) => !STOPWORDS.has(w));
  return [...new Set((meaningful.length ? meaningful : words).map(singular))].slice(0, MAX_TOKENS);
};

/** Lower-cases, splits "OnlyIAS" into "only ias", and turns punctuation into single spaces. */
const normalized = (column: Prisma.Sql) => Prisma.sql`
  regexp_replace(
    regexp_replace(
      lower(regexp_replace(coalesce(${column}, ''), '([a-z])([A-Z])', '\\1 \\2', 'g')),
      '[''’⁠]', '', 'g'),
    '[^a-z0-9ऀ-ॿ]+', ' ', 'g')`;

/** One token against one space-padded column: matches the start of any word. */
const wordMatch = (column: Prisma.Sql, token: string): Prisma.Sql => {
  // "test 5" must find "Test - 05" but not "Test 15" or "2025"
  if (/^\d{1,2}$/.test(token)) return Prisma.sql`${column} ~ ${` 0*${Number(token)} `}`;
  const patterns = [token, ...(SYNONYMS[token] ?? [])].map((t) => `% ${t}%`);
  return Prisma.sql`${column} LIKE ANY (${patterns})`;
};

/** Descriptions are long, so match word starts on the raw text instead of normalizing it. Tokens are always regex-safe. */
const descriptionMatch = (token: string): Prisma.Sql =>
  Prisma.sql`descr ~* ${/^\d{1,2}$/.test(token) ? `\\m0*${Number(token)}\\M` : `\\m${token}`}`;

/** "understand" ↔ "Under Stand", "gs3" ↔ "GS-3": allow a space between any two letters. */
const spacedMatch = (token: string): Prisma.Sql =>
  /^[a-z]{5,}$/.test(token) || /^(?=.*\d)(?=.*[a-z])[a-z0-9]+$/.test(token)
    ? Prisma.sql`haystack ~ ${` ${[...token].join(" ?")}`}`
    : Prisma.sql`FALSE`;

/** Every book as searchable text: one normalized, space-padded column per kind of field. */
const DOCS_CTE = Prisma.sql`
WITH fields AS MATERIALIZED (
  SELECT b.id, b.stock, b."isOutOfStock", b."createdAt",
    ' ' || ${normalized(Prisma.sql`b.title`)} || ' ' AS title,
    ' ' || ${normalized(Prisma.sql`b.author || ' | ' || coalesce(b.publication, '')`)} || ' ' AS people,
    ' ' || ${normalized(Prisma.sql`b.isbn`)} || ' ' AS isbn,
    ' ' || ${normalized(Prisma.sql`(
      SELECT string_agg(n.name, ' | ') FROM (
        SELECT c.name FROM "Category" c
          WHERE c.id = b."categoryId"
             OR c.id IN (SELECT bc."categoryId" FROM "BookCategory" bc WHERE bc."bookId" = b.id)
        UNION
        SELECT s.name FROM "Subcategory" s
          WHERE s.id = b."subcategoryId"
             OR s.id IN (SELECT bs."subcategoryId" FROM "BookSubcategory" bs WHERE bs."bookId" = b.id)
      ) n)`)} || ' ' AS cats,
    b.description AS descr
  FROM "Book" b
), docs AS MATERIALIZED (
  SELECT *, title || '|' || people || '|' || cats || '|' || isbn AS haystack
  FROM fields
)`;

const runSearch = async (tokens: string[], phrase: string, inDescription = false): Promise<string[]> => {
  const conditions = tokens.map((t) => {
    const options = [wordMatch(Prisma.sql`haystack`, t), spacedMatch(t)];
    if (inDescription) options.push(descriptionMatch(t));
    return Prisma.sql`(${Prisma.join(options, " OR ")})`;
  });

  const scores = tokens.map((t) => Prisma.sql`(CASE
    WHEN title LIKE ${`% ${t} %`}                   THEN 8
    WHEN ${wordMatch(Prisma.sql`title`, t)}         THEN 6
    WHEN ${wordMatch(Prisma.sql`people`, t)}        THEN 4
    WHEN ${wordMatch(Prisma.sql`cats`, t)}          THEN 3
    ELSE 1 END)`);
  // "test 1" should rank "Test - 01" above "Test 13 [Modern India - 1]"
  tokens.forEach((t, i) => {
    const previous = tokens[i - 1];
    if (previous && /^\d+$/.test(t))
      scores.push(Prisma.sql`(CASE WHEN title ~ ${` ${previous}[a-z]* 0*${Number(t)} `} THEN 6 ELSE 0 END)`);
  });

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    ${DOCS_CTE}
    SELECT id FROM docs
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY
      ${Prisma.join(scores, " + ")}
        + (CASE WHEN title LIKE ${`% ${phrase}%`} THEN 10 ELSE 0 END)
        + (CASE WHEN title LIKE ${` ${phrase}%`}  THEN 5  ELSE 0 END) DESC,
      (stock > 0 AND NOT "isOutOfStock") DESC,
      "createdAt" DESC, id`;
  return rows.map((r) => r.id);
};

/** Edits needed to turn `a` into `b`, counting a swap of neighbouring letters as one. */
const editDistance = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
};

/** Swaps words the catalogue doesn't contain for its closest word ("vajeeram" → "vajiram"). */
const correctSpelling = async (tokens: string[]): Promise<string[]> => {
  const vocabulary = await prisma.$queryRaw<{ word: string; uses: number }[]>`
    ${DOCS_CTE}
    SELECT word, count(*)::int AS uses
    FROM docs, regexp_split_to_table(haystack, '[ |]+') AS word
    WHERE word ~ '^[a-z]{3,}$'
    GROUP BY word`;

  return tokens.map((token) => {
    if (!/^[a-z]{4,}$/.test(token) || vocabulary.some((v) => v.word.startsWith(token))) return token;
    const maxEdits = token.length >= 7 ? 2 : 1;
    const closest = vocabulary
      .filter((v) => v.word[0] === token[0] && Math.abs(v.word.length - token.length) <= maxEdits)
      .map((v) => ({ ...v, distance: editDistance(token, v.word) }))
      .filter((v) => v.distance <= maxEdits)
      .sort((a, b) => a.distance - b.distance || b.uses - a.uses)[0];
    return closest?.word ?? token;
  });
};

/**
 * Returns the ids of every matching book, best match first.
 *
 * Every word of the query has to match somewhere, in any order and in any mix of
 * title, author, publisher, ISBN, category and subcategory. Only when that finds
 * nothing do we widen: first to descriptions (long and keyword-stuffed, so too
 * noisy to include up front), then by correcting likely spelling mistakes.
 */
export const searchBookIds = async (query: string): Promise<string[]> => {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const phrase = normalize(query);

  const exact = await runSearch(tokens, phrase);
  if (exact.length) return exact;

  const inDescriptions = await runSearch(tokens, phrase, true);
  if (inDescriptions.length) return inDescriptions;

  const corrected = await correctSpelling(tokens);
  return corrected.some((t, i) => t !== tokens[i]) ? runSearch(corrected, corrected.join(" ")) : [];
};
