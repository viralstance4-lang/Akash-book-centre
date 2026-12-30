type CodInput = {
  isCodEnabled: boolean;
  radiusKm: number;
  hasPrintBook: boolean;
  hasSpiralBinding: boolean;
  /** Straight-line km from the store, or null while the customer's location isn't known. */
  distanceKm: number | null;
};

export type CodStatus = { state: "available" | "unavailable" | "needs-address"; message: string };

/** Explains whether Cash on Delivery can be used. orders.service.ts enforces the same rules when the order is placed. */
export function getCodStatus({ isCodEnabled, radiusKm, hasPrintBook, hasSpiralBinding, distanceKm }: CodInput): CodStatus {
  const no = (message: string): CodStatus => ({ state: "unavailable", message });
  if (!isCodEnabled)    return no("Cash on Delivery is currently unavailable.");
  if (hasPrintBook)     return no("Not available for Print Books. Please pay online.");
  if (hasSpiralBinding) return no("Not available with Spiral Binding. Please pay online.");
  if (distanceKm === null)
    return { state: "needs-address", message: `Only within ${radiusKm} km of our store. Enter your address to check.` };
  if (distanceKm > radiusKm)
    return no(`Not available at this location (${distanceKm.toFixed(1)} km away). Only within ${radiusKm} km of our store.`);
  return { state: "available", message: `Available at this location (${distanceKm.toFixed(1)} km from our store).` };
}
