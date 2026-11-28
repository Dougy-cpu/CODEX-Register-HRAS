import { Readable } from "node:stream";
import { Client } from "@replit/object-storage";
import { getOptionalEnv, isProductionEnv } from "./env";

export class SponsorStorageError extends Error {
  constructor(
    message: string,
    readonly operation: "put" | "stream" | "delete",
    readonly objectKey?: string,
  ) {
    super(message);
    this.name = "SponsorStorageError";
  }
}

export interface SponsorObjectStorage {
  put(objectKey: string, contents: Buffer): Promise<void>;
  stream(objectKey: string): Readable;
  delete(objectKey: string): Promise<void>;
}

export class ReplitSponsorObjectStorage implements SponsorObjectStorage {
  private client?: Client;

  private getClient(): Client {
    this.client ??= new Client();
    return this.client;
  }

  async put(objectKey: string, contents: Buffer): Promise<void> {
    const result = await this.getClient().uploadFromBytes(objectKey, contents, { compress: false });
    if (!result.ok) {
      throw new SponsorStorageError(result.error.message, "put", objectKey);
    }
  }

  stream(objectKey: string): Readable {
    return this.getClient().downloadAsStream(objectKey);
  }

  async delete(objectKey: string): Promise<void> {
    const result = await this.getClient().delete(objectKey, { ignoreNotFound: true });
    if (!result.ok) {
      throw new SponsorStorageError(result.error.message, "delete", objectKey);
    }
  }
}

export class MemorySponsorObjectStorage implements SponsorObjectStorage {
  private readonly objects = new Map<string, Buffer>();

  async put(objectKey: string, contents: Buffer): Promise<void> {
    this.objects.set(objectKey, Buffer.from(contents));
  }

  stream(objectKey: string): Readable {
    const contents = this.objects.get(objectKey);
    if (!contents) {
      const stream = new Readable({ read() {} });
      queueMicrotask(() =>
        stream.destroy(new SponsorStorageError("File not found.", "stream", objectKey)),
      );
      return stream;
    }
    return Readable.from(Buffer.from(contents));
  }

  async delete(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }
}

let overrideStorage: SponsorObjectStorage | undefined;
let defaultStorage: SponsorObjectStorage | undefined;

export function getSponsorObjectStorage(): SponsorObjectStorage {
  if (overrideStorage) return overrideStorage;
  if (!defaultStorage) {
    if (process.env.NODE_ENV === "test") {
      defaultStorage = new MemorySponsorObjectStorage();
    } else {
      if (isProductionEnv() && !getOptionalEnv("SPONSOR_STORAGE_PREFIX")) {
        throw new SponsorStorageError(
          "SPONSOR_STORAGE_PREFIX must be configured before sponsor files are enabled in production.",
          "put",
        );
      }
      defaultStorage = new ReplitSponsorObjectStorage();
    }
  }
  return defaultStorage;
}

export function setSponsorObjectStorageForTests(storage?: SponsorObjectStorage): void {
  overrideStorage = storage;
  defaultStorage = undefined;
}

export function sponsorObjectKey(sponsorId: number, assetId: string, version: number): string {
  const prefix = getOptionalEnv("SPONSOR_STORAGE_PREFIX") ?? "hras-review";
  return `${prefix.replace(/^\/+|\/+$/g, "")}/sponsors/${sponsorId}/${assetId}/${version}`;
}
