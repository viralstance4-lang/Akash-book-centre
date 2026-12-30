import { execFile } from "child_process";
import { randomUUID } from "crypto";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";

import env from "../config/env";
import AppError from "./AppError";
import logger from "../config/logger";

const execFileAsync = promisify(execFile);

const API_BASE   = "https://api.imagekit.io/v1";
const UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload";
const AUTH       = `Basic ${Buffer.from(`${env.IMAGEKIT_PRIVATE_KEY}:`).toString("base64")}`;

type MulterFileLike = {
  buffer: Buffer;
  mimetype?: string;
  originalname?: string;
};

/** Authenticated call to ImageKit's management API. Returns the raw response so callers can treat 404s etc. themselves. */
export const imagekitRequest = (pathAndQuery: string, init: RequestInit = {}) =>
  fetch(`${API_BASE}${pathAndQuery}`, {
    ...init,
    headers: { ...init.headers, Authorization: AUTH },
    signal: AbortSignal.timeout(20_000),
  });

const isJxl = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0x0a) ||
  b.subarray(0, 12).equals(Buffer.from([0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]));

/**
 * ImageKit stores JPEG XL files but can't resize or convert them, and most
 * browsers can't display them — so turn them into PNG first (djxl comes from
 * the libjxl-tools package installed in the Dockerfile).
 */
const jxlToPng = async (buffer: Buffer): Promise<Buffer> => {
  const dir = await mkdtemp(path.join(tmpdir(), "jxl-"));
  try {
    const input  = path.join(dir, "in.jxl");
    const output = path.join(dir, "out.png");
    await writeFile(input, buffer);
    await execFileAsync("djxl", [input, output], { timeout: 20_000 });
    return await readFile(output);
  } catch (err) {
    logger.error({ err }, "[IMAGEKIT] JXL conversion failed");
    throw new AppError("This .jxl image could not be read — please upload a JPG or PNG instead", 400, "IMAGE_UNREADABLE");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

const extensionFor = (file: MulterFileLike) => {
  const fromName = path.extname(file.originalname ?? "").slice(1).toLowerCase();
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  const fromMime = file.mimetype?.split("/")[1]?.replace(/\+.*$/, "");
  return fromMime && /^[a-z0-9]{2,5}$/.test(fromMime) ? fromMime : "jpg";
};

export const uploadImage = async (file: MulterFileLike, folder = "books") => {
  const jxl    = isJxl(file.buffer);
  const buffer = jxl ? await jxlToPng(file.buffer) : file.buffer;
  const name   = `${randomUUID()}.${jxl ? "png" : extensionFor(file)}`;

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)]), name);
  form.append("fileName", name);
  form.append("folder", `/bookstore/${folder}`);
  form.append("useUniqueFileName", "false");

  let response: Response;
  try {
    response = await fetch(UPLOAD_URL, {
      method: "POST",
      headers: { Authorization: AUTH },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    logger.error({ err }, "[IMAGEKIT] Upload failed");
    throw new AppError("Image upload failed — please try again", 502, "IMAGE_UPLOAD_FAILED");
  }

  if (!response.ok) {
    logger.error({ status: response.status, body: await response.text() }, "[IMAGEKIT] Upload rejected");
    throw new AppError("Image upload failed — please try again", 502, "IMAGE_UPLOAD_FAILED");
  }

  const result = (await response.json()) as { url: string; fileId: string };

  return {
    url: result.url.split("?")[0],
    // ImageKit deletes by fileId, not by path — so that's what the DB's publicId columns hold.
    publicId: result.fileId,
  };
};

/** ImageKit file ids are 24 hex characters; anything else (seeded demo covers, old Cloudinary ids) isn't ours to delete. */
const isImagekitFileId = (id: string) => /^[0-9a-f]{24}$/i.test(id);

export const deleteImage = async (publicId: string) => {
  if (!publicId || !isImagekitFileId(publicId)) return;

  const response = await imagekitRequest(`/files/${publicId}`, { method: "DELETE" });
  // 404 = already gone, which is what the caller wanted.
  if (!response.ok && response.status !== 404) {
    throw new Error(`ImageKit delete failed with status ${response.status}`);
  }
};
