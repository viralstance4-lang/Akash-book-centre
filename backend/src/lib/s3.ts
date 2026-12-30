import crypto from "crypto";
import type { Readable } from "stream";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import env from "../config/env";
import logger from "../config/logger";

const s3 = new S3Client({
  region: env.AWS_REGION,
  credentials: env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
    ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY }
    : undefined,
});

type MulterFileLike = {
  buffer:       Buffer;
  originalname: string;
  mimetype?:    string;
};

/**
 * Uploads a print-order PDF to S3 and returns the same shape imagekit.ts's
 * uploadImage() returns, so call sites can treat the two providers uniformly.
 * The bucket is fully private (Block Public Access on) — `url` here is not a
 * client-reachable link, only an internal S3 key used later by getFile().
 */
export const uploadFile = async (file: MulterFileLike, folder = "print-orders") => {
  const ext = (file.originalname.split(".").pop() || "pdf").toLowerCase();
  const key = `${folder}/${crypto.randomUUID()}.${ext}`;

  await s3.send(new PutObjectCommand({
    Bucket:      env.AWS_S3_BUCKET,
    Key:         key,
    Body:        file.buffer,
    ContentType: file.mimetype || "application/pdf",
  }));

  return {
    url:      key, // S3 key, not a public URL — bucket is private
    publicId: key, // mirrors ImageKit's { url, publicId } shape; same value here since S3 has no separate id
  };
};

/**
 * Returns an object's bytes as a live stream (plus its known size) for the
 * authenticated pdf.controller.ts proxy to pipe straight through to the client,
 * instead of buffering the whole file in server memory first.
 */
export const getFileStream = async (
  key: string,
): Promise<{ stream: Readable; contentLength?: number }> => {
  const result = await s3.send(new GetObjectCommand({
    Bucket: env.AWS_S3_BUCKET,
    Key:    key,
  }));
  return {
    // Body is a Node Readable stream at runtime in this SDK's Node build
    stream: result.Body as Readable,
    contentLength: result.ContentLength,
  };
};

const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

/**
 * Temporary link that lets the browser fetch a private object straight from S3
 * at full speed, instead of relaying every byte through this server.
 */
export const getDownloadUrl = (key: string, contentDisposition: string): Promise<string> =>
  getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key:    key,
      ResponseContentType:        "application/pdf",
      ResponseContentDisposition: contentDisposition,
    }),
    { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
  );

export const fileExists = async (key: string): Promise<boolean> => {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
    return true;
  } catch (err) {
    // Without the s3:ListBucket permission, S3 answers 403 rather than 404 for a missing object
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404 || status === 403) {
      logger.warn({ key, status }, "[S3] File not found or not readable");
      return false;
    }
    throw err;
  }
};

export const deleteFile = async (key: string): Promise<void> => {
  if (!key) return;
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
  } catch {
    // Best-effort cleanup — mirrors imagekit.ts's deleteImage swallow-on-failure behavior.
  }
};
