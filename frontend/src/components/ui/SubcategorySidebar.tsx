import { Layers3 } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import type { Subcategory } from "../../api/categories.api";
import { optimizeImage } from "../../utils/optimizeImage";

type Props = {
  subcategories: Subcategory[];
  activeSlug?: string | null;
  /** Where a subcategory leads. */
  hrefFor: (slug: string) => string;
  /** Swap the current history entry, so Back leaves the category instead of stepping through each choice. */
  replace?: boolean;
};

/** Left column of a category: only that category's own subcategories. */
export default function SubcategorySidebar({ subcategories, activeSlug, hrefFor, replace = false }: Props) {
  const asideRef  = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Long lists scroll on their own; keep the chosen one in view after coming back.
  useLayoutEffect(() => {
    const aside = asideRef.current;
    const item  = activeRef.current;
    if (!aside || !item) return;
    const isVisible = item.offsetTop >= aside.scrollTop && item.offsetTop + item.offsetHeight <= aside.scrollTop + aside.clientHeight;
    if (!isVisible) aside.scrollTop = item.offsetTop - (aside.clientHeight - item.offsetHeight) / 2;
  }, [activeSlug, subcategories.length]);

  return (
    <aside ref={asideRef} aria-label="Subcategories"
      className="w-[80px] sm:w-[104px] shrink-0 sticky top-[125px] sm:top-16 md:top-[125px] lg:top-16 self-start max-h-[calc(100vh-125px)] sm:max-h-[calc(100vh-4rem)] md:max-h-[calc(100vh-125px)] lg:max-h-[calc(100vh-4rem)] overflow-y-auto border-r border-gray-100 bg-white pb-[70px] md:pb-0 scrollbar-none">
      {subcategories.map((sub) => {
        const active = sub.slug === activeSlug;
        return (
          <Link key={sub.id} ref={active ? activeRef : undefined} to={hrefFor(sub.slug)} replace={replace}
            onClick={() => window.scrollTo(0, 0)} aria-current={active ? "page" : undefined}
            className={`w-full flex flex-col items-center gap-1 px-1.5 py-3 border-l-[3px] transition-colors ${
              active ? "border-red-500 bg-red-50/70" : "border-transparent hover:bg-gray-50"
            }`}>
            <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl overflow-hidden bg-[#f4efe7] shrink-0 flex items-center justify-center">
              {sub.imageUrl ? (
                <img src={optimizeImage(sub.imageUrl, 112)} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <Layers3 size={18} className="text-text-muted/50" strokeWidth={1.4} />
              )}
            </div>
            <span className={`text-[10px] sm:text-[11px] leading-tight text-center break-words w-full px-0.5 ${
              active ? "text-red-500 font-semibold" : "text-gray-600"
            }`}>
              {sub.name}
            </span>
          </Link>
        );
      })}
    </aside>
  );
}
