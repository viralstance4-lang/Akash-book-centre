/**
 * Order date + time as shown to customers and admins on invoices and emails.
 * Pinned to IST: the server usually runs in UTC, which would print a time 5.5h off.
 */
export const formatOrderDateTime = (value: Date | string): string =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric", month: "long", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  });
