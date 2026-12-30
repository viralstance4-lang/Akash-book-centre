import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

/**
 * useState that survives leaving the page and coming back with the Back button.
 * The value belongs to one entry in the browser history, so opening the same page
 * again from a link starts fresh.
 */
export function useHistoryState<T>(name: string, initial: T) {
  const { key, pathname } = useLocation();
  const storageKey = `page-state:${key}:${pathname}:${name}`;

  const [value, setValue] = useState<T>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved === null ? initial : (JSON.parse(saved) as T);
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  }, [storageKey, value]);

  return [value, setValue] as const;
}
