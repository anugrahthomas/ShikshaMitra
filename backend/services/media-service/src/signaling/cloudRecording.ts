import { createReadStream } from "node:fs";
import { logger } from "../logger.js";

/**
 * Cloud recording upload — provider interface mirroring the SMS
 * provider pattern in auth-service/src/services/sms.ts (interface +
 * factory + a local default that never sends anything anywhere).
 *
 * Providers:
 *   local — the default. The file stays on disk under RECORDINGS_DIR;
 *     upload() is a no-op that reports the local path. Nothing leaves
 *     the machine.
 *   s3    — an S3-compatible bucket (AWS S3, MinIO, or any endpoint
 *     speaking the S3 API) via the official AWS SDK v3 client
 *     (@aws-sdk/client-s3). Needs S3_ENDPOINT, S3_BUCKET, S3_REGION,
 *     S3_ACCESS_KEY and S3_SECRET_KEY. The SDK is imported lazily
 *     inside upload() so the local provider — and its tests — never
 *     need the package installed.
 *
 * Honesty rule: when s3 is selected but any credential is missing,
 * isConfigured() is false and upload() throws a plain-English error
 * instead of failing silently or faking an upload. The recording
 * stays local-only and its record says so (see recordings.ts).
 * The S3 upload itself is implemented-but-unverified: no creds and
 * no shell exist here to run it against a real bucket.
 */

export interface CloudRecordingProvider {
  readonly name: string;
  isConfigured(): boolean;
  upload(localPath: string, key: string): Promise<{ location: string }>;
}

export interface CloudRecordingSettings {
  provider: string;
  s3Endpoint?: string;
  s3Bucket?: string;
  s3Region?: string;
  s3AccessKey?: string;
  s3SecretKey?: string;
}

const localProvider: CloudRecordingProvider = {
  name: "local",
  isConfigured(): boolean {
    return true;
  },
  async upload(localPath: string, key: string): Promise<{ location: string }> {
    logger.info("cloud recording: local provider keeps " + key + " on disk");
    return { location: "local:" + localPath };
  },
};

function s3Configured(settings: CloudRecordingSettings): boolean {
  return Boolean(
    settings.s3Endpoint &&
      settings.s3Bucket &&
      settings.s3Region &&
      settings.s3AccessKey &&
      settings.s3SecretKey,
  );
}

function s3Provider(settings: CloudRecordingSettings): CloudRecordingProvider {
  return {
    name: "s3",
    isConfigured(): boolean {
      return s3Configured(settings);
    },
    async upload(localPath: string, key: string): Promise<{ location: string }> {
      if (!s3Configured(settings)) {
        throw new Error(
          "S3 cloud recording is not configured: set S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY and S3_SECRET_KEY",
        );
      }
      // Dynamic import: only the s3 path needs @aws-sdk/client-s3.
      const sdk = (await import("@aws-sdk/client-s3")) as unknown as {
        S3Client: new (opts: Record<string, unknown>) => unknown;
        PutObjectCommand: new (input: Record<string, unknown>) => unknown;
      };
      const client = new sdk.S3Client({
        endpoint: settings.s3Endpoint,
        region: settings.s3Region,
        credentials: {
          accessKeyId: settings.s3AccessKey,
          secretAccessKey: settings.s3SecretKey,
        },
        // S3-compatible endpoints (MinIO and friends) need path-style URLs.
        forcePathStyle: true,
      }) as {
        send: (cmd: unknown) => Promise<unknown>;
      };
      const command = new sdk.PutObjectCommand({
        Bucket: settings.s3Bucket,
        Key: key,
        Body: createReadStream(localPath),
        ContentType: "video/mp4",
      });
      await client.send(command);
      const location =
        settings.s3Endpoint + "/" + settings.s3Bucket + "/" + key;
      logger.info("cloud recording: uploaded " + key + " to " + location);
      return { location };
    },
  };
}

/** Factory: "s3" selects the S3 provider, anything else is local. */
export function cloudRecordingProvider(
  settings: CloudRecordingSettings,
): CloudRecordingProvider {
  if (settings.provider === "s3") return s3Provider(settings);
  return localProvider;
}

/** Object key for a recording in the bucket: recordings/<room>/<file>. */
export function cloudUploadKey(roomId: string, fileName: string): string {
  return "recordings/" + roomId + "/" + fileName;
}
