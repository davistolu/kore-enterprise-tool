import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { HttpStatus, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors';
import type { Env } from '../../config/env';
import { storageProblem } from './problem';

/** The person sees that their file is the trouble. The reason is for whoever runs the server. */
export class StorageDown extends AppError {
  constructor(readonly reason: string) {
    super(HttpStatus.SERVICE_UNAVAILABLE, 'files_unavailable', "Files can't be saved or opened right now. Please try again later, or tell your administrator.");
  }
}

/** Private files. Nothing here has a public address: the API reads a file and hands it over after checking who is asking. */
export abstract class FileStore {
  abstract put(key: string, body: Buffer, type: string): Promise<void>;
  /** Null when there is no such file. */
  abstract get(key: string): Promise<Buffer | null>;
  abstract remove(key: string): Promise<void>;
}

/** Keys are made by our own code, but a wrong one must still never reach outside the folder. */
const SAFE_KEY = /^[a-z0-9-]+(\/[a-z0-9-]+)*\.[a-z0-9]+$/i;

export class DiskFiles extends FileStore {
  constructor(private readonly root: string) {
    super();
  }
  private at(key: string) {
    if (!SAFE_KEY.test(key)) throw new Error('Not a usable file key.');
    return path.join(this.root, ...key.split('/'));
  }
  async put(key: string, body: Buffer) {
    const file = this.at(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body, { mode: 0o600 });
  }
  get(key: string) {
    return readFile(this.at(key)).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
  }
  remove = (key: string) => rm(this.at(key), { force: true });
}

export class S3Files extends FileStore {
  private readonly log = new Logger('Files');
  private readonly client: S3Client;
  private readonly bucket: string;
  constructor(env: Env) {
    super();
    this.bucket = env.S3_BUCKET!;
    this.client = new S3Client({
      region: env.S3_REGION ?? 'auto', endpoint: env.S3_ENDPOINT, forcePathStyle: Boolean(env.S3_ENDPOINT),
      // Without keys, the server's own cloud identity is used.
      credentials: env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } : undefined,
    });
  }
  async put(key: string, body: Buffer, type: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: type })).catch((e: unknown) => this.fail(e));
  }
  async get(key: string) {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      if (e instanceof NoSuchKey) return null;
      return this.fail(e);
    }
  }
  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })).catch((e: unknown) => this.fail(e));
  }
  private fail(e: unknown): never {
    const down = new StorageDown(storageProblem(e));
    this.log.error(`${down.reason} (${(e as Error).name}: ${(e as Error).message})`);
    throw down;
  }
}
