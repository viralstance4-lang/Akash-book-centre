import api from "./axios";
import type { ApiSuccessResponse } from "../types";

export type MediaResourceType = "image" | "video";

export type MediaItem = {
  /** ImageKit file id */
  publicId: string;
  name: string;
  url: string;
  resourceType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** True if this file is still referenced by a book, banner, category, etc. */
  inUse: boolean;
};

export type MediaPage = {
  items: MediaItem[];
  nextCursor: string | null;
};

export type MediaSort = "asc" | "desc";

export type GetMediaParams = {
  type: MediaResourceType;
  cursor?: string | null;
  /** "asc" = oldest first — the default, since finding old files to clean up is the point. */
  sort?: MediaSort;
  /** "YYYY-MM-DD" */
  dateFrom?: string;
  dateTo?: string;
};

export const getMedia = async ({ type, cursor, sort, dateFrom, dateTo }: GetMediaParams) => {
  const response = await api.get<ApiSuccessResponse<MediaPage>>("/admin/media", {
    params: { type, cursor: cursor ?? undefined, sort, from: dateFrom, to: dateTo },
  });
  return response.data;
};

export const deleteMedia = async (publicId: string) => {
  const response = await api.delete<ApiSuccessResponse<null>>(
    `/admin/media/${encodeURIComponent(publicId)}`,
  );
  return response.data;
};

export type BulkDeleteResult = { deleted: string[]; notFound: string[] };

export const bulkDeleteMedia = async (publicIds: string[]) => {
  const response = await api.post<ApiSuccessResponse<BulkDeleteResult>>("/admin/media/bulk-delete", {
    publicIds,
  });
  return response.data;
};

export type MediaUsage = {
  storageBytes: number;
  storageIncludedBytes: number;
  /** This calendar month */
  bandwidthBytes: number;
  bandwidthIncludedBytes: number;
};

export const getMediaUsage = async () => {
  const response = await api.get<ApiSuccessResponse<MediaUsage>>("/admin/media/usage");
  return response.data;
};
