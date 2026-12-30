import archiver from "archiver";
import { type RequestHandler } from "express";
import { Readable } from "stream";
import prisma from "../../lib/prisma";
import AppError from "../../lib/AppError";
import logger from "../../config/logger";
import { fileExists, getDownloadUrl, getFileStream } from "../../lib/s3";
import { contentDisposition, createZipPath, isValidZipLink, pdfFileName, zipEntryName } from "./pdf.links";

type Disposition = "inline" | "attachment";
type StoredFile  = { storageProvider: string; filePublicId: string; fileUrl: string };

/** Opens a stored PDF as a stream, wherever it actually lives. */
const openStoredFile = async (file: StoredFile): Promise<{ stream: Readable; contentLength?: number }> => {
  if (file.storageProvider === "S3") return getFileStream(file.filePublicId);

  const cloudRes = await fetch(file.fileUrl, { redirect: "follow" });
  if (!cloudRes.ok || !cloudRes.body) {
    throw new AppError("Could not retrieve file from storage", 502, "FETCH_FAILED");
  }
  const length = cloudRes.headers.get("content-length");
  return {
    stream: Readable.fromWeb(cloudRes.body as import("stream/web").ReadableStream),
    contentLength: length ? Number(length) : undefined,
  };
};

const assertCanAccess = (user: { id: string; role: string } | undefined, ownerId: string) => {
  if (user?.role !== "ADMIN" && user?.id !== ownerId) throw new AppError("Forbidden", 403, "FORBIDDEN");
};

/**
 * Fetches a PrintFile's bytes — from S3 (authenticated GetObjectCommand, the
 * bucket is private) or from Cloudinary (legacy pre-migration orders, plain
 * fetch of the stored URL) depending on storageProvider — and pipes it to the
 * client with proper Content-Type and Content-Disposition headers.
 *
 * The Cloudinary raw/image URL alone often serves the file as
 * application/octet-stream (no extension), causing browsers to download
 * it as ".file". By proxying here we can force application/pdf either way.
 */
const serveFile = async (
  fileId: string,
  disposition: Disposition,
  req: Express.Request & { user?: { id: string; role: string } },
  res: any,
  next: any,
) => {
  try {
    const file = await prisma.printFile.findUnique({
      where:   { id: fileId },
      include: { printOrder: { select: { userId: true } } },
    });

    if (!file) throw new AppError("File not found", 404, "FILE_NOT_FOUND");

    assertCanAccess(req.user, file.printOrder.userId);

    // Fetch the file's bytes as a stream from wherever it actually lives — piped
    // straight through to the client instead of buffered fully in server memory,
    // so the browser starts receiving bytes as soon as the source does.
    const { stream, contentLength } = await openStoredFile(file);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", contentDisposition(disposition, pdfFileName(file.originalName)));
    if (contentLength !== undefined) res.setHeader("Content-Length", contentLength);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");

    stream.on("error", (err) => {
      if (!res.headersSent) next(err);
      else res.destroy(err);
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/pdf/view/:fileId — opens PDF inline in browser */
export const viewFile: RequestHandler = (req, res, next) =>
  void serveFile(req.params.fileId as string, "inline", req as any, res, next);

/** GET /api/v1/pdf/download/:fileId — forces browser save-as dialog */
export const downloadFile: RequestHandler = (req, res, next) =>
  void serveFile(req.params.fileId as string, "attachment", req as any, res, next);

/**
 * GET /api/v1/pdf/link/:fileId?disposition=inline|attachment
 * Checks access, then returns a short-lived URL the browser loads directly from storage.
 */
export const getFileLink: RequestHandler<{ fileId: string }> = async (req, res, next) => {
  try {
    const file = await prisma.printFile.findUnique({
      where:   { id: req.params.fileId },
      include: { printOrder: { select: { userId: true } } },
    });
    if (!file) throw new AppError("File not found", 404, "FILE_NOT_FOUND");
    assertCanAccess(req.user, file.printOrder.userId);

    let url = file.fileUrl;
    if (file.storageProvider === "S3") {
      if (!(await fileExists(file.filePublicId)))
        throw new AppError("This file is no longer available", 404, "FILE_NOT_FOUND");
      const disposition: Disposition = req.query.disposition === "inline" ? "inline" : "attachment";
      url = await getDownloadUrl(file.filePublicId, contentDisposition(disposition, pdfFileName(file.originalName)));
    }
    res.json({ success: true, message: "Link created", data: { url } });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/pdf/zip-link/:printOrderId — checks access and returns a signed path to the ZIP below. */
export const getZipLink: RequestHandler<{ printOrderId: string }> = async (req, res, next) => {
  try {
    const order = await prisma.printOrder.findUnique({
      where:   { id: req.params.printOrderId },
      include: { files: true },
    });
    if (!order) throw new AppError("Print order not found", 404, "NOT_FOUND");
    assertCanAccess(req.user, order.userId);
    if (order.files.length === 0) throw new AppError("This order has no files", 404, "FILE_NOT_FOUND");

    // Found out now, this is a clear message; found out mid-download, it's a broken ZIP.
    const present = await Promise.all(order.files.map((f) => f.storageProvider !== "S3" || fileExists(f.filePublicId)));
    const missing = order.files.filter((_, i) => !present[i]).map((f) => f.originalName);
    if (missing.length) throw new AppError(`No longer available: ${missing.join(", ")}`, 404, "FILE_NOT_FOUND");

    res.json({ success: true, message: "Link created", data: { path: createZipPath(order.id) } });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/pdf/zip/:printOrderId?expires&signature — every PDF of the order in one ZIP.
 * Streamed file by file, so memory use stays flat however large the order is.
 */
export const downloadZip: RequestHandler<{ printOrderId: string }> = async (req, res, next) => {
  try {
    const { printOrderId } = req.params;
    if (!isValidZipLink(printOrderId, req.query.expires, req.query.signature))
      throw new AppError("This download link has expired. Please click download again.", 403, "LINK_EXPIRED");

    const files = await prisma.printFile.findMany({ where: { printOrderId }, orderBy: [{ order: "asc" }, { id: "asc" }] });
    if (files.length === 0) throw new AppError("This order has no files", 404, "FILE_NOT_FOUND");

    // PDFs are already compressed; storing them as-is keeps the ZIP as fast as the network.
    const archive = archiver("zip", { store: true });
    let current: Readable | undefined;

    archive.on("error", (err) => res.destroy(err));
    res.on("close", () => {
      if (res.writableFinished) return;
      current?.destroy(); // customer cancelled — stop pulling from storage
      archive.abort();
    });

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", contentDisposition("attachment", `print-order-${printOrderId.slice(0, 8)}.zip`));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Accel-Buffering", "no"); // nginx would otherwise spool large ZIPs to disk
    archive.pipe(res);

    for (const [i, file] of files.entries()) {
      if (res.destroyed) return;
      const { stream } = await openStoredFile(file);
      current = stream;
      // One at a time: a storage connection left waiting behind a large file would time out.
      await new Promise<void>((resolve, reject) => {
        stream.once("error", reject);
        res.once("close", resolve);
        archive.once("entry", () => { res.off("close", resolve); resolve(); });
        archive.append(stream, { name: zipEntryName(file.originalName, i, file.copies) });
      });
    }
    if (!res.destroyed) await archive.finalize();
  } catch (error) {
    if (!res.headersSent) return next(error);
    // Too late for an error page: cut the connection so the browser reports a failed download
    logger.error({ err: (error as Error).message, printOrderId: req.params.printOrderId }, "[PDF] ZIP download failed");
    res.destroy();
  }
};
