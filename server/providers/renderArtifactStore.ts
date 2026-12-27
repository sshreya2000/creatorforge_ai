import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { GoogleAuth } from 'google-auth-library';
import { SERVER_CONFIG } from '../config';
import { parseGcsBucketSpec } from './clipStore';
import { resolveSafeJobDir } from './storageProvider';
import type { RenderJob } from '../../src/types/studio';

export type ArtifactFilename = 'output.mp4' | 'narration.wav' | 'subtitles.srt' | 'subtitles.vtt';

export interface ArtifactMeta {
  sizeBytes: number;
  contentType: string;
}

export interface RenderArtifactBackend {
  readonly kind: 'local' | 'gcs';
  saveJob(job: RenderJob): Promise<void>;
  getJob(jobId: string): Promise<RenderJob | null>;
  listJobs(): Promise<RenderJob[]>;
  deleteJob(jobId: string): Promise<void>;
  putArtifact(jobId: string, filename: ArtifactFilename, localFilePath: string, contentType: string): Promise<void>;
  statArtifact(jobId: string, filename: ArtifactFilename): Promise<ArtifactMeta | null>;
  openArtifactStream(
    jobId: string,
    filename: ArtifactFilename,
    range?: { start: number; end: number }
  ): Promise<NodeJS.ReadableStream>;
  deleteJobArtifacts(jobId: string): Promise<void>;
}

function safeJobId(jobId: string): string {
  const clean = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) throw new Error('Invalid render job identifier.');
  return clean;
}

export class LocalRenderArtifactBackend implements RenderArtifactBackend {
  readonly kind = 'local' as const;
  private readonly rootDir: string;

  constructor(rootDir: string = SERVER_CONFIG.tempRenderRoot) {
    this.rootDir = rootDir;
  }

  private jobsDir(): string {
    const dir = path.join(this.rootDir, '_jobs');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private jobFilePath(jobId: string): string {
    return path.join(this.jobsDir(), `${safeJobId(jobId)}.json`);
  }

  private artifactPath(jobId: string, filename: ArtifactFilename): string {
    const id = safeJobId(jobId);
    const dir =
      this.rootDir === SERVER_CONFIG.tempRenderRoot
        ? resolveSafeJobDir(id)
        : path.resolve(this.rootDir, id);
    return path.join(dir, filename);
  }

  async saveJob(job: RenderJob): Promise<void> {
    const file = this.jobFilePath(job.id);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(job), 'utf8');
    fs.renameSync(tmp, file);
  }

  async getJob(jobId: string): Promise<RenderJob | null> {
    const file = this.jobFilePath(jobId);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as RenderJob;
    } catch {
      return null;
    }
  }

  async listJobs(): Promise<RenderJob[]> {
    const dir = this.jobsDir();
    const out: RenderJob[] = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as RenderJob);
      } catch {
        // Ignore malformed/concurrently deleted job file
      }
    }
    return out;
  }

  async deleteJob(jobId: string): Promise<void> {
    fs.rmSync(this.jobFilePath(jobId), { force: true });
  }

  async putArtifact(
    jobId: string,
    filename: ArtifactFilename,
    localFilePath: string
  ): Promise<void> {
    const target = this.artifactPath(jobId, filename);
    if (path.resolve(localFilePath) === path.resolve(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(localFilePath, target);
  }

  async statArtifact(jobId: string, filename: ArtifactFilename): Promise<ArtifactMeta | null> {
    const target = this.artifactPath(jobId, filename);
    if (!fs.existsSync(target)) return null;
    const stat = fs.statSync(target);
    if (stat.size <= 0) return null;
    const contentType =
      filename === 'output.mp4'
        ? 'video/mp4'
        : filename === 'narration.wav'
          ? 'audio/wav'
          : filename === 'subtitles.vtt'
            ? 'text/vtt; charset=utf-8'
            : 'application/x-subrip; charset=utf-8';
    return { sizeBytes: stat.size, contentType };
  }

  async openArtifactStream(
    jobId: string,
    filename: ArtifactFilename,
    range?: { start: number; end: number }
  ): Promise<NodeJS.ReadableStream> {
    const target = this.artifactPath(jobId, filename);
    return range
      ? fs.createReadStream(target, { start: range.start, end: range.end })
      : fs.createReadStream(target);
  }

  async deleteJobArtifacts(jobId: string): Promise<void> {
    const id = safeJobId(jobId);
    const dir =
      this.rootDir === SERVER_CONFIG.tempRenderRoot
        ? resolveSafeJobDir(id)
        : path.resolve(this.rootDir, id);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export class GcsRenderArtifactBackend implements RenderArtifactBackend {
  readonly kind = 'gcs' as const;
  private readonly bucket: string;
  private readonly prefix: string;
  private readonly auth: GoogleAuth;

  constructor(bucket: string, rawPrefix = '') {
    this.bucket = bucket;
    const clean = rawPrefix.replace(/creatorforge-clips\/?$/, '').replace(/^\/+|\/+$/g, '');
    this.prefix = clean ? `${clean}/creatorforge-renders/` : 'creatorforge-renders/';
    this.auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/devstorage.read_write'],
    });
  }

  private jobObjectName(jobId: string): string {
    return `${this.prefix}jobs/${safeJobId(jobId)}.json`;
  }

  private artifactObjectName(jobId: string, filename: ArtifactFilename): string {
    return `${this.prefix}artifacts/${safeJobId(jobId)}/${filename}`;
  }

  private async getToken(): Promise<string> {
    const client = await this.auth.getClient();
    const tokenRes = await client.getAccessToken();
    const token = typeof tokenRes === 'string' ? tokenRes : tokenRes?.token;
    if (!token) throw new Error('Failed to obtain GCS access token via ADC.');
    return token;
  }

  async saveJob(job: RenderJob): Promise<void> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.jobObjectName(job.id));
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&name=${name}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(job),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GCS saveJob failed (${res.status}): ${body.slice(0, 200)}`);
    }
  }

  async getJob(jobId: string): Promise<RenderJob | null> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.jobObjectName(jobId));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}?alt=media`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`GCS getJob failed (${res.status})`);
    }
    return (await res.json()) as RenderJob;
  }

  async listJobs(): Promise<RenderJob[]> {
    const token = await this.getToken();
    const prefix = `${this.prefix}jobs/`;
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o?prefix=${encodeURIComponent(prefix)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { items?: Array<{ name?: string }> };
    const names = (json.items || [])
      .map((i) => i.name)
      .filter((n): n is string => Boolean(n && n.endsWith('.json')));
    const jobs = await Promise.all(
      names.map(async (objName) => {
        const id = path.basename(objName, '.json');
        return this.getJob(id).catch(() => null);
      })
    );
    return jobs.filter((j): j is RenderJob => j !== null);
  }

  async deleteJob(jobId: string): Promise<void> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.jobObjectName(jobId));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`GCS deleteJob failed (${res.status})`);
    }
  }

  async putArtifact(
    jobId: string,
    filename: ArtifactFilename,
    localFilePath: string,
    contentType: string
  ): Promise<void> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.artifactObjectName(jobId, filename));
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&name=${name}`;
    const data = fs.readFileSync(localFilePath);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GCS artifact upload failed (${res.status}): ${body.slice(0, 200)}`);
    }
  }

  async statArtifact(jobId: string, filename: ArtifactFilename): Promise<ArtifactMeta | null> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.artifactObjectName(jobId, filename));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`GCS statArtifact failed (${res.status})`);
    }
    const meta = (await res.json()) as { size?: string; contentType?: string };
    const sizeBytes = Number(meta.size || 0);
    if (sizeBytes <= 0) return null;
    return { sizeBytes, contentType: meta.contentType || 'application/octet-stream' };
  }

  async openArtifactStream(
    jobId: string,
    filename: ArtifactFilename,
    range?: { start: number; end: number }
  ): Promise<NodeJS.ReadableStream> {
    const token = await this.getToken();
    const name = encodeURIComponent(this.artifactObjectName(jobId, filename));
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}?alt=media`;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (range) {
      headers.Range = `bytes=${range.start}-${range.end}`;
    }
    const res = await fetch(url, { headers });
    if (!res.ok || !res.body) {
      throw new Error(`GCS artifact stream failed (${res.status})`);
    }
    return Readable.fromWeb(res.body as never);
  }

  async deleteJobArtifacts(jobId: string): Promise<void> {
    const token = await this.getToken();
    const files: ArtifactFilename[] = ['output.mp4', 'narration.wav', 'subtitles.srt', 'subtitles.vtt'];
    await Promise.all(
      files.map(async (f) => {
        const name = encodeURIComponent(this.artifactObjectName(jobId, f));
        const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${name}`;
        await fetch(url, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      })
    );
  }
}

export function createDefaultRenderArtifactBackend(): RenderArtifactBackend {
  const gcsSpec = parseGcsBucketSpec(SERVER_CONFIG.clipStorageBucket);
  return gcsSpec
    ? new GcsRenderArtifactBackend(gcsSpec.bucket, gcsSpec.prefix)
    : new LocalRenderArtifactBackend();
}

export const defaultRenderArtifactStore = createDefaultRenderArtifactBackend();
