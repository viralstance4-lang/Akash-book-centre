/**
 * Asks ImageKit for a copy of an image capped to `width` pixels, so images are
 * fetched already sized for how big they're actually rendered. `c-at_max` keeps
 * the aspect ratio and never enlarges a small original. Format (WebP) and
 * quality are optimized automatically by ImageKit's account settings.
 *
 * Pass no `width` (e.g. for a click-to-zoom view) to keep full resolution.
 *
 * URLs that aren't ImageKit's (Open Library seed covers, etc.) pass through unchanged.
 */
export function optimizeImage(url: string | null | undefined, width?: number): string {
  if (!url) return url ?? "";
  if (!width || !url.startsWith("https://ik.imagekit.io/")) return url;

  return `${url}${url.includes("?") ? "&" : "?"}tr=w-${width},c-at_max`;
}
