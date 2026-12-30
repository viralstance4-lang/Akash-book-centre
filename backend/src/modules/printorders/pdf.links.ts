import crypto from "crypto";
import env from "../../config/env";

const ZIP_LINK_TTL_SECONDS = 5 * 60;

const sign = (printOrderId: string, expires: number) =>
  crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update(`print-zip:${printOrderId}:${expires}`).digest("hex");

/**
 * A ZIP is downloaded by plain browser navigation (so the browser streams it to
 * disk and shows progress), which can't carry an Authorization header. The link
 * itself is therefore signed, for this one order, for a few minutes.
 */
export const createZipPath = (printOrderId: string): string => {
  const expires = Math.floor(Date.now() / 1000) + ZIP_LINK_TTL_SECONDS;
  return `/pdf/zip/${printOrderId}?expires=${expires}&signature=${sign(printOrderId, expires)}`;
};

export const isValidZipLink = (printOrderId: string, expires: unknown, signature: unknown): boolean => {
  if (typeof expires !== "string" || typeof signature !== "string" || !/^\d+$/.test(expires)) return false;
  if (Number(expires) < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(printOrderId, Number(expires)));
  const actual   = Buffer.from(signature);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

const withPdfExtension = (name: string) => (name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`);

export const pdfFileName = (originalName: string) => withPdfExtension(originalName.trim() || "document");

/** "03 - Notes (2 copies).pdf" — numbered like the admin list, so names are unique and stay in print order. */
export const zipEntryName = (originalName: string, index: number, copies: number): string => {
  const base = pdfFileName(originalName).slice(0, -4).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120).trim();
  return `${String(index + 1).padStart(2, "0")} - ${base} (${copies} ${copies === 1 ? "copy" : "copies"}).pdf`;
};

export const contentDisposition = (type: "inline" | "attachment", fileName: string): string => {
  const ascii   = fileName.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
};
