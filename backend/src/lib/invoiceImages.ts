import logger from "../config/logger";

const FETCH_TIMEOUT_MS = 8_000;
const MAX_BYTES        = 5 * 1024 * 1024;

/**
 * Small thumbnail of a product image. ImageKit covers are resized and converted
 * to JPEG because PDFs (and several email clients) can't show WebP/AVIF; other
 * hosts' URLs are returned unchanged.
 */
export const invoiceThumbnailUrl = (url: string): string =>
  url.startsWith("https://ik.imagekit.io/")
    ? `${url}${url.includes("?") ? "&" : "?"}tr=w-200,c-at_max,f-jpg`
    : url;

/** pdfkit can only embed JPEG and PNG. */
const isEmbeddable = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
  b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

/** Never throws — an invoice must still go out when a product image can't be loaded. */
const fetchImage = async (url: string): Promise<Buffer | undefined> => {
  try {
    const res = await fetch(invoiceThumbnailUrl(url), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("Image too large");
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!isEmbeddable(buffer)) throw new Error("Not a JPEG or PNG");
    return buffer;
  } catch (err) {
    logger.warn({ err: (err as Error).message, url }, "[INVOICE] Product image unavailable — using placeholder");
    return undefined;
  }
};

/** Downloads each distinct image once, in parallel. Missing ones are left out of the map. */
export const loadInvoiceImages = async (urls: (string | undefined)[]): Promise<Map<string, Buffer>> => {
  const unique = [...new Set(urls.filter((u): u is string => Boolean(u)))];
  const loaded = await Promise.all(unique.map(async (url) => [url, await fetchImage(url)] as const));
  return new Map(loaded.filter((e): e is readonly [string, Buffer] => e[1] !== undefined));
};
