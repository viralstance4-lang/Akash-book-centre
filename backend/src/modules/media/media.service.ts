import AppError from "../../lib/AppError";
import { deleteImage, imagekitRequest } from "../../lib/imagekit";
import prisma from "../../lib/prisma";

type ResourceType = "image" | "video";
type SortDirection = "asc" | "desc";

/** Every image this app uploads lives under this folder (see lib/imagekit.ts's uploadImage). */
const FOLDER = "/bookstore/";
const PAGE_SIZE = 60;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ListMediaParams = {
  resourceType: ResourceType;
  /** Offset of the next page, as returned in `nextCursor`. */
  nextCursor?: string;
  /** "asc" = oldest first — the default, since finding old files to clean up is the point. */
  sort?: SortDirection;
  /** "YYYY-MM-DD", from inclusive / to exclusive. Silently ignored if not in that shape. */
  dateFrom?: string;
  dateTo?: string;
};

type ImageKitFile = {
  fileId: string;
  name: string;
  url: string;
  size: number;
  width?: number;
  height?: number;
  createdAt: string;
};

const readJson = async <T>(response: Response): Promise<T> => {
  if (!response.ok) throw new AppError(`ImageKit request failed (${response.status})`, 502, "IMAGEKIT_ERROR");
  return (await response.json()) as T;
};

export const listMedia = async ({ resourceType, nextCursor, sort = "asc", dateFrom, dateTo }: ListMediaParams) => {
  const clauses = [`path : "${FOLDER}"`];
  if (dateFrom && DATE_RE.test(dateFrom)) clauses.push(`createdAt >= "${dateFrom}"`);
  if (dateTo && DATE_RE.test(dateTo)) clauses.push(`createdAt < "${dateTo}"`);

  const skip = Math.max(0, Number.parseInt(nextCursor ?? "0", 10) || 0);
  const params = new URLSearchParams({
    searchQuery: clauses.join(" AND "),
    fileType:    resourceType === "video" ? "non-image" : "image",
    sort:        sort === "desc" ? "DESC_CREATED" : "ASC_CREATED",
    skip:        String(skip),
    // One extra row tells us whether there is a next page.
    limit:       String(PAGE_SIZE + 1),
  });

  const files = await readJson<ImageKitFile[]>(await imagekitRequest(`/files?${params}`));

  return {
    resources:  files.slice(0, PAGE_SIZE),
    nextCursor: files.length > PAGE_SIZE ? String(skip + PAGE_SIZE) : null,
  };
};

/**
 * Every ImageKit file id currently referenced by a live DB record. Used to warn
 * an admin before they delete an asset that's still shown somewhere on the site —
 * deleting here only removes the ImageKit file, it never touches these rows, so
 * an in-use deletion leaves a broken image behind instead of a crash.
 */
export const getInUsePublicIds = async (): Promise<Set<string>> => {
  const [books, bookImages, banners, categories, subcategories, categorySections, siteSettings] =
    await Promise.all([
      prisma.book.findMany({ select: { coverPublicId: true } }),
      prisma.bookImage.findMany({ select: { publicId: true } }),
      prisma.banner.findMany({ select: { publicId: true, desktopPublicId: true, mobilePublicId: true } }),
      prisma.category.findMany({ select: { imagePublicId: true } }),
      prisma.subcategory.findMany({ select: { imagePublicId: true } }),
      prisma.categorySection.findMany({ select: { imagePublicId: true } }),
      prisma.siteSettings.findFirst({ select: { logoPublicId: true } }),
    ]);

  const ids = new Set<string>();
  const add = (v?: string | null) => { if (v) ids.add(v); };

  books.forEach((b) => add(b.coverPublicId));
  bookImages.forEach((b) => add(b.publicId));
  banners.forEach((b) => { add(b.publicId); add(b.desktopPublicId); add(b.mobilePublicId); });
  categories.forEach((c) => add(c.imagePublicId));
  subcategories.forEach((s) => add(s.imagePublicId));
  categorySections.forEach((c) => add(c.imagePublicId));
  add(siteSettings?.logoPublicId);

  return ids;
};

export const deleteMediaAsset = (fileId: string): Promise<void> => deleteImage(fileId);

/**
 * Deletes up to 100 files (ImageKit's own cap, enforced by bulkDeleteMediaSchema)
 * in one go. ImageKit rejects the whole batch with a 404 if any id is already
 * gone, so those are dropped and the rest retried once.
 */
export const deleteMediaAssets = async (fileIds: string[]): Promise<{ deleted: string[]; notFound: string[] }> => {
  const send = (ids: string[]) =>
    imagekitRequest("/files/batch/deleteByFileIds", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ fileIds: ids }),
    });

  const first = await send(fileIds);
  if (first.status !== 404) {
    await readJson(first);
    return { deleted: fileIds, notFound: [] };
  }

  const { missingFileIds = [] } = (await first.json()) as { missingFileIds?: string[] };
  const remaining = fileIds.filter((id) => !missingFileIds.includes(id));
  if (remaining.length > 0) await readJson(await send(remaining));
  return { deleted: remaining, notFound: missingFileIds };
};

/** Included in ImageKit's Lite plan; usage above these is billed per GB, not blocked. */
const INCLUDED_BANDWIDTH_BYTES = 40e9;
const INCLUDED_STORAGE_BYTES   = 10e9;

/** This calendar month's ImageKit usage against what the plan includes. */
export const getUsage = async () => {
  const day   = (d: Date) => d.toISOString().slice(0, 10);
  const now   = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end   = new Date(now.getTime() + 24 * 60 * 60 * 1000); // endDate is exclusive

  const usage = await readJson<{ bandwidthBytes: number; mediaLibraryStorageBytes: number }>(
    await imagekitRequest(`/accounts/usage?startDate=${day(start)}&endDate=${day(end)}`),
  );
  return {
    storageBytes:           usage.mediaLibraryStorageBytes,
    storageIncludedBytes:   INCLUDED_STORAGE_BYTES,
    bandwidthBytes:         usage.bandwidthBytes,
    bandwidthIncludedBytes: INCLUDED_BANDWIDTH_BYTES,
  };
};
