import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleAuth } from 'google-auth-library';
import { SERVER_CONFIG } from '../config';

const PREFIX = 'clipref:';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ClipValidationError extends Error {
  readonly missingClips: Array<{ sceneOrder: number; sceneTitle: string; clipRef: string }>;

  constructor(missingClips: Array<{ sceneOrder: number; sceneTitle: string; clipRef: string }>) {
    const details = missingClips
      .map((m) => `Scene ${m.sceneOrder} ("${m.sceneTitle}") -> ${m.clipRef}`)
      .join('; ');
    super(`Missing or expired scene clip(s): ${details}. Please regenerate the missing clip(s) before rendering.`);
    this.name = 'ClipValidationError';
    this.missingClips = missingClips;
  }
}

export interface ClipStorageEntry {
  id: string;
  mtimeMs: number;
}

export interface ClipStorageBackend {
  put(id: string, data: Buffer): Promise<void>;
  get(id: string): Promise<Buffer | null>;
  exists(id: string): Promise<boolean>;
  delete(id: string): Promise<void>;
  list(): Promise<ClipStorageEntry[]>;
}

export class LocalDiskClipBackend implements ClipStorageBackend {
  private readonly dir: string;

  constructor(dir: string = SERVER_CONFIG.clipLocalDir) {
    this.dir = dir;
  }

  private filePath(id: string): string {
    return path.join(this.dir, `${id}.mp4`);
  }

  async put(id: string, data: Buffer): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true });
    const target = this.filePath(id);
    const tmp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, target);
  }

  async get(id: string): Promise<Buffer | null> {
    const target = this.filePath(id);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  }

  async exists(id: string): Promise<boolean> {
    return fs.existsSync(this.filePath(id));
  }

  async delete(id: string): Promise<void> {
    fs.rmSync(this.filePath(id), { force: true });
  }

  async list(): Promise<ClipStorageEntry[]> {
    if (!fs.existsSync(this.dir)) return [];
    const entries: ClipStorageEntry[] = [];
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.mp4')) continue;
      const id = f.slice(0, -4);
      if (!UUID_RE.test(id)) continue;
      try {
        const stat = fs.statSync(path.join(this.dir, f));
        entries.push({ id, mtimeMs: stat.mtimeMs });
      } catch {
        // File may have been deleted concurrently
      }
    }
    return entries;
  }
}

export function parseGcsBucketSpec(spec: string): { bucket: string; prefix: string } | null {
  const trimmed = spec.trim();
  if (!trimmed) return null;
  const withoutScheme = trimmed.startsWith('gs://') ? trimmed.slice(5) : trimmed;
  const slashIdx = withoutScheme.indexOf('/');
  if (slashIdx === -1) {
    return { bucket: withoutScheme, prefix: 'creatorforge-clips/' };
  }
  const bucket = withoutScheme.slice(0, slashIdx);
  const rawPrefix = withoutScheme.slice(slashIdx + 1).replace(/^\/+|\/+$/g, '');
  return {
    bucket,
    prefix: rawPrefix ? `${rawPrefix}/creatorforge-clips/` : 'creatorforge-clips/',
  };
}

export class GcsClipBackend implements ClipStorageBackend {
  private readonly bucket: string;
  private readonly prefix: string;
  private readonly auth: GoogleAuth;

  constructor(bucket: string, prefix: string) {
    this.bucket = bucket;
    this.prefix = prefix;
    this.auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/devstorage.read_write'],
    });
  }

  private objectName(id: string): string {
    return `${this.prefix}${id}.mp4`;
  }

  private async getToken(): Promise<string> {
    const client = await this.auth.getClient();
    const tokenRes = await client.getAccessToken();
    const token = typeof tokenRes === 'string' ? tokenRes : tokenRes?.token;
    if (!token) {
      throw new Error('Failed to obtain Google Cloud Storage access token via ADC.');
    }
    return token;
  }

  async put(id: string, data: Buffer): Promise<void> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.objectName(id));
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&name=${name}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'video/mp4',
      },
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GCS clip upload failed (${res.status}): ${body.slice(0, 200)}`);
    }
  }

  async get(id: string): Promise<Buffer | null> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.objectName(id));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}?alt=media`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GCS clip download failed (${res.status}): ${body.slice(0, 200)}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async exists(id: string): Promise<boolean> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.objectName(id));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new Error(`GCS clip metadata check failed (${res.status})`);
    }
    return true;
  }

  async delete(id: string): Promise<void> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.objectName(id));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GCS clip delete failed (${res.status}): ${body.slice(0, 200)}`);
    }
  }

  async list(): Promise<ClipStorageEntry[]> {
    const token = await this.getToken();
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o?prefix=${encodeURIComponent(this.prefix)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      items?: Array<{ name?: string; updated?: string; timeCreated?: string }>;
    };
    const entries: ClipStorageEntry[] = [];
    for (const item of json.items || []) {
      if (!item.name || !item.name.endsWith('.mp4')) continue;
      const base = item.name.slice(this.prefix.length, -4);
      if (!UUID_RE.test(base)) continue;
      const ts = Date.parse(item.updated || item.timeCreated || '');
      entries.push({ id: base, mtimeMs: Number.isFinite(ts) ? ts : Date.now() });
    }
    return entries;
  }
}

export function extractClipId(value: string | undefined): string | null {
  if (!value || !value.startsWith(PREFIX)) return null;
  const id = value.slice(PREFIX.length);
  if (!UUID_RE.test(id)) {
    throw new Error(`Invalid clip reference: ${value}`);
  }
  return id;
}

/**
 * Concurrency-safe, lease-aware clip store.
 * - Never deletes a clip that is leased by an active render job.
 * - Never performs global age-based deletion inside saveClip().
 * - Cleans up clips when all jobs referencing them finish or via abandoned-clip GC.
 */
export class ClipStore {
  private readonly backend: ClipStorageBackend;
  private readonly activeLeases = new Map<string, Set<string>>();
  private readonly jobToClips = new Map<string, Set<string>>();
  private gcLock: Promise<void> = Promise.resolve();

  constructor(backend?: ClipStorageBackend) {
    if (backend) {
      this.backend = backend;
    } else {
      const gcsSpec = parseGcsBucketSpec(SERVER_CONFIG.clipStorageBucket);
      this.backend = gcsSpec
        ? new GcsClipBackend(gcsSpec.bucket, gcsSpec.prefix)
        : new LocalDiskClipBackend();
    }
  }

  async saveClip(base64: string): Promise<string> {
    const id = crypto.randomUUID();
    await this.backend.put(id, Buffer.from(base64, 'base64'));
    return PREFIX + id;
  }

  async loadClip(value: string): Promise<Buffer> {
    if (!value.startsWith(PREFIX)) {
      return Buffer.from(value, 'base64');
    }
    const id = extractClipId(value)!;
    const data = await this.backend.get(id);
    if (!data) {
      throw new Error(
        `Scene clip ${value} is missing or expired. Please regenerate this clip before rendering.`
      );
    }
    return data;
  }

  async hasClip(value: string): Promise<boolean> {
    if (!value.startsWith(PREFIX)) return Boolean(value);
    const id = extractClipId(value);
    if (!id) return false;
    return this.backend.exists(id);
  }

  acquireClipsForJob(jobId: string, clipValues: Array<string | undefined>): void {
    const jobSet = this.jobToClips.get(jobId) || new Set<string>();
    for (const val of clipValues) {
      if (!val || !val.startsWith(PREFIX)) continue;
      const id = extractClipId(val);
      if (!id) continue;
      jobSet.add(id);
      const holders = this.activeLeases.get(id) || new Set<string>();
      holders.add(jobId);
      this.activeLeases.set(id, holders);
    }
    if (jobSet.size > 0) {
      this.jobToClips.set(jobId, jobSet);
    }
  }

  isClipLeased(clipId: string): boolean {
    const holders = this.activeLeases.get(clipId);
    return Boolean(holders && holders.size > 0);
  }

  async releaseJobClips(
    jobId: string,
    options: { deleteUnreferenced?: boolean } = { deleteUnreferenced: true }
  ): Promise<number> {
    return this.withSerializedCleanup(async () => {
      const clipIds = this.jobToClips.get(jobId);
      if (!clipIds) return 0;
      this.jobToClips.delete(jobId);

      let deleted = 0;
      for (const clipId of clipIds) {
        const holders = this.activeLeases.get(clipId);
        if (holders) {
          holders.delete(jobId);
          if (holders.size === 0) {
            this.activeLeases.delete(clipId);
          }
        }
        if (options.deleteUnreferenced !== false && !this.isClipLeased(clipId)) {
          await this.backend.delete(clipId).catch(() => {});
          deleted++;
        }
      }
      return deleted;
    });
  }

  async validateClipsForScenes(
    scenes: Array<{ order: number; title: string; generatedClipBase64?: string }>
  ): Promise<void> {
    const missing: Array<{ sceneOrder: number; sceneTitle: string; clipRef: string }> = [];
    for (const scene of scenes) {
      const val = scene.generatedClipBase64;
      if (!val || !val.startsWith(PREFIX)) continue;
      let exists = false;
      try {
        exists = await this.hasClip(val);
      } catch {
        exists = false;
      }
      if (!exists) {
        missing.push({
          sceneOrder: scene.order,
          sceneTitle: scene.title,
          clipRef: val,
        });
      }
    }
    if (missing.length > 0) {
      throw new ClipValidationError(missing);
    }
  }

  async purgeAbandonedClips(
    abandonedMaxAgeMs: number = SERVER_CONFIG.clipAbandonedTtlMs,
    now: number = Date.now()
  ): Promise<number> {
    return this.withSerializedCleanup(async () => {
      const entries = await this.backend.list();
      let removed = 0;
      for (const entry of entries) {
        if (this.isClipLeased(entry.id)) continue;
        if (now - entry.mtimeMs > abandonedMaxAgeMs) {
          await this.backend.delete(entry.id).catch(() => {});
          removed++;
        }
      }
      return removed;
    });
  }

  private withSerializedCleanup<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.gcLock.then(fn, fn);
    this.gcLock = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }
}

export const defaultClipStore = new ClipStore();

export function saveClip(base64: string): Promise<string> {
  return defaultClipStore.saveClip(base64);
}

export function loadClip(value: string): Promise<Buffer> {
  return defaultClipStore.loadClip(value);
}

export function acquireClipsForJob(jobId: string, clipValues: Array<string | undefined>): void {
  defaultClipStore.acquireClipsForJob(jobId, clipValues);
}

export function releaseJobClips(
  jobId: string,
  options?: { deleteUnreferenced?: boolean }
): Promise<number> {
  return defaultClipStore.releaseJobClips(jobId, options);
}

export function validateClipsForScenes(
  scenes: Array<{ order: number; title: string; generatedClipBase64?: string }>
): Promise<void> {
  return defaultClipStore.validateClipsForScenes(scenes);
}

export function purgeAbandonedClips(abandonedMaxAgeMs?: number): Promise<number> {
  return defaultClipStore.purgeAbandonedClips(abandonedMaxAgeMs);
}
