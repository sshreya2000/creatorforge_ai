import fs from 'fs';
import path from 'path';
import { SERVER_CONFIG } from '../config';

/**
 * Ephemeral Zero-Storage Manager:
 * Rendered MP4 files live strictly in an isolated temp folder under /tmp/creatorforge-renders
 * so users can preview and download them immediately. Expired or dismissed files are deleted.
 */
export function ensureTempRoot(): string {
  fs.mkdirSync(SERVER_CONFIG.tempRenderRoot, { recursive: true });
  return SERVER_CONFIG.tempRenderRoot;
}

export function resolveSafeJobDir(jobId: string): string {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('Invalid render job identifier.');
  }
  const root = ensureTempRoot();
  const dir = path.resolve(root, safeId);
  if (!dir.startsWith(root + path.sep)) {
    throw new Error('Resolved path escapes temporary render directory.');
  }
  return dir;
}

export function cleanupJobDirectory(jobId: string): void {
  try {
    const dir = resolveSafeJobDir(jobId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Non-fatal cleanup error
  }
}

export function getTempStorageStats(): { activeFiles: number; totalBytes: number } {
  try {
    const root = ensureTempRoot();
    const entries = fs.readdirSync(root, { withFileTypes: true });
    let activeFiles = 0;
    let totalBytes = 0;

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const mp4Path = path.join(root, entry.name, 'output.mp4');
      if (fs.existsSync(mp4Path)) {
        const stat = fs.statSync(mp4Path);
        activeFiles++;
        totalBytes += stat.size;
      }
    }
    return { activeFiles, totalBytes };
  } catch {
    return { activeFiles: 0, totalBytes: 0 };
  }
}

export function purgeExpiredTempDirs(maxAgeMs: number): number {
  let removed = 0;
  try {
    const root = ensureTempRoot();
    const now = Date.now();
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(root, entry.name);
      const stat = fs.statSync(dir);
      if (now - stat.mtimeMs > maxAgeMs) {
        fs.rmSync(dir, { recursive: true, force: true });
        removed++;
      }
    }
  } catch {
    // Ignore GC errors
  }
  return removed;
}
