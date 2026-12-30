import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const STORAGE_KEY = "scroll-positions";
const GIVE_UP_AFTER_MS = 5000;
const SETTLED_FRAMES = 15;

const readSaved = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}"); } catch { return {}; }
};
const positions = readSaved();

/** New pages open at the top; Back/Forward returns to where the customer had scrolled. */
export default function ScrollManager() {
  const { key, pathname } = useLocation();
  const navigationType = useNavigationType();
  const keyRef = useRef(key);
  const pathRef = useRef<string | null>(null);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const remember = () => { positions[keyRef.current] = window.scrollY; };
    const persist = () => {
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions)); } catch { /* storage full or blocked */ }
    };
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("scroll", remember);
      window.removeEventListener("pagehide", persist);
    };
  }, []);

  useLayoutEffect(() => {
    const pathChanged = pathRef.current !== pathname;
    pathRef.current = pathname;
    keyRef.current = key;

    const target = navigationType === "POP" ? positions[key] ?? 0 : 0;
    if (target === 0) {
      if (pathChanged) window.scrollTo(0, 0);
      return;
    }

    // The list may still be loading, so keep trying until the page is tall enough and
    // has settled. Any input from the customer takes over immediately.
    const startedAt = Date.now();
    let settled = 0;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      userEvents.forEach((e) => window.removeEventListener(e, stop));
    };
    const userEvents = ["wheel", "touchstart", "keydown", "mousedown"] as const;
    const step = () => {
      if (Math.abs(window.scrollY - target) > 1) {
        window.scrollTo(0, target);
        settled = 0;
      } else {
        settled += 1;
      }
      if (settled >= SETTLED_FRAMES || Date.now() - startedAt > GIVE_UP_AFTER_MS) stop();
      else frame = requestAnimationFrame(step);
    };
    userEvents.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    step();
    return stop;
  }, [key, pathname, navigationType]);

  return null;
}
