import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { searchBookIds } from "../api/books.api";
import type { Book } from "../types";

const DEBOUNCE_MS = 300;

/**
 * Narrows an already-loaded list of books to those matching `search`, best match
 * first. Matching happens on the server so every search box gives the same results.
 */
export function useBookSearch(books: Book[], search: string) {
  const query = search.trim();
  const [debounced, setDebounced] = useState(query);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: ids, isError, isFetching } = useQuery({
    queryKey: ["books", "search", debounced],
    queryFn:  () => searchBookIds(debounced),
    enabled:  debounced !== "",
    placeholderData: (prev) => prev, // keep the last results on screen while typing
  });

  const results = useMemo(() => {
    if (!query) return books;
    if (!ids || isError) return [];
    const byId = new Map(books.map((b) => [b.id, b]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }, [books, ids, isError, query]);

  return {
    results,
    /** First search still running, so there is nothing to show yet. */
    isSearching: query !== "" && !isError && (!ids || (results.length === 0 && (isFetching || query !== debounced))),
    isError: query !== "" && isError,
  };
}
