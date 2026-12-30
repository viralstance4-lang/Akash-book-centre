type Amount = number | string | null | undefined;

/** A book's own spiral binding charge per copy (0 = free), or the site-wide default when it has none. Mirrors backend lib/spiralCharge.ts. */
export const spiralChargeFor = (book: { spiralBindingCharge?: Amount } | null | undefined, siteDefault: Amount): number =>
  Number(book?.spiralBindingCharge ?? siteDefault ?? 30);

/** Text for a spiral charge that is paid once per copy: "₹30", or "₹30 × 5 = ₹150" for several copies. */
export const spiralChargeText = (perCopy: number, quantity: number, format: (amount: number) => string): string =>
  quantity > 1 ? `${format(perCopy)} × ${quantity} = ${format(perCopy * quantity)}` : format(perCopy);
