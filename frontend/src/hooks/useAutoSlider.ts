import { useEffect, useRef, useState } from "react";

const SLIDE_EVERY_MS = 3500;
/** After the customer swipes, scrolls or uses an arrow, leave the slider alone for this long. */
const RESUME_AFTER_MS = 6000;

/**
 * Horizontal card slider: arrow state, paging, and automatic sliding one card
 * at a time (back to the start after the last one).
 *
 * Holds still while the customer is using it (mouse over, keyboard focus, just
 * swiped), while it is off screen, and for people whose device asks for less motion.
 */
export function useAutoSlider(itemCount: number) {
  const containerRef    = useRef<HTMLDivElement>(null);
  const trackRef        = useRef<HTMLDivElement>(null);
  const lastTouchedRef  = useRef(0);
  const [canLeft,  setCanLeft]  = useState(false);
  const [canRight, setCanRight] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const track     = trackRef.current;
    if (!container || !track) return;

    const maxScroll = () => track.scrollWidth - track.clientWidth;
    const syncButtons = () => {
      setCanLeft(track.scrollLeft > 4);
      setCanRight(track.scrollLeft < maxScroll() - 4);
    };
    syncButtons();
    const resizeObserver = new ResizeObserver(syncButtons);
    resizeObserver.observe(track);
    track.addEventListener("scroll", syncButtons, { passive: true });

    const markTouched = () => { lastTouchedRef.current = Date.now(); };
    const touchEvents = ["touchstart", "touchmove", "touchend", "wheel"] as const;
    touchEvents.forEach((e) => container.addEventListener(e, markTouched, { passive: true }));

    let isOnScreen = false;
    const visibility = new IntersectionObserver(([entry]) => { isOnScreen = entry.isIntersecting; }, { threshold: 0.4 });
    visibility.observe(container);

    const canHover      = window.matchMedia("(hover: hover)"); // touch screens keep :hover stuck after a tap
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const timer = setInterval(() => {
      if (!isOnScreen || document.hidden || reducedMotion.matches || maxScroll() <= 4) return;
      if (Date.now() - lastTouchedRef.current < RESUME_AFTER_MS) return;
      if ((canHover.matches && container.matches(":hover")) || container.querySelector(":focus-visible")) return;

      const cards  = Array.from(track.children) as HTMLElement[];
      const atEnd  = track.scrollLeft >= maxScroll() - 4;
      const next   = cards.map((c) => c.offsetLeft - cards[0].offsetLeft).find((left) => left > track.scrollLeft + 4);
      track.scrollTo({ left: atEnd ? 0 : (next ?? 0), behavior: "smooth" });
    }, SLIDE_EVERY_MS);

    return () => {
      clearInterval(timer);
      visibility.disconnect();
      resizeObserver.disconnect();
      track.removeEventListener("scroll", syncButtons);
      touchEvents.forEach((e) => container.removeEventListener(e, markTouched));
    };
  }, [itemCount]);

  const scroll = (dir: "left" | "right") => {
    const track = trackRef.current;
    if (!track) return;
    lastTouchedRef.current = Date.now();
    track.scrollBy({ left: dir === "left" ? -track.clientWidth : track.clientWidth, behavior: "smooth" });
  };

  return { containerRef, trackRef, canLeft, canRight, scroll };
}
