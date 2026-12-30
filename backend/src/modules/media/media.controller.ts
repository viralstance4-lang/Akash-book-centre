import type { Request, Response, NextFunction } from "express";
import AppError from "../../lib/AppError";
import * as mediaService from "./media.service";
import { bulkDeleteMediaSchema } from "./media.schema";

const parseResourceType = (raw: unknown): "image" | "video" => (raw === "video" ? "video" : "image");
const str = (raw: unknown): string | undefined => (typeof raw === "string" && raw ? raw : undefined);

export const listMedia = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const resourceType = parseResourceType(req.query.type);
    const cursor   = str(req.query.cursor);
    const sort     = req.query.sort === "desc" ? "desc" : "asc";
    const dateFrom = str(req.query.from);
    const dateTo   = str(req.query.to);

    const [{ resources, nextCursor }, inUseIds] = await Promise.all([
      mediaService.listMedia({ resourceType, nextCursor: cursor, sort, dateFrom, dateTo }),
      mediaService.getInUsePublicIds(),
    ]);

    const items = resources.map((r) => ({
      publicId:     r.fileId,
      name:         r.name,
      url:          r.url,
      resourceType,
      bytes:        r.size,
      width:        r.width ?? null,
      height:       r.height ?? null,
      createdAt:    r.createdAt,
      inUse:        inUseIds.has(r.fileId),
    }));

    res.json({ success: true, message: "Media fetched", data: { items, nextCursor } });
  } catch (err) { next(err); }
};

export const deleteMedia = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const publicId = req.params.publicId as string;
    if (!publicId) throw new AppError("Missing publicId", 400, "MISSING_PUBLIC_ID");

    await mediaService.deleteMediaAsset(publicId);
    res.json({ success: true, message: "Media deleted" });
  } catch (err) { next(err); }
};

export const bulkDeleteMedia = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { publicIds } = bulkDeleteMediaSchema.parse(req.body);
    const result = await mediaService.deleteMediaAssets(publicIds);
    res.json({ success: true, message: "Media deleted", data: result });
  } catch (err) { next(err); }
};

export const getUsage = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const usage = await mediaService.getUsage();
    res.json({ success: true, message: "Usage fetched", data: usage });
  } catch (err) { next(err); }
};
