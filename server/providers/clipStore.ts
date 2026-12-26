import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Clips stay on the server so the render request stays small (Cloud Run rejects large bodies).
const DIR = path.join(os.tmpdir(), 'creatorforge-clips');
const PREFIX = 'clipref:';
const TTL_MS = 2 * 60 * 60 * 1000;

export function saveClip(base64: string): string {
  fs.mkdirSync(DIR, { recursive: true });
  for (const f of fs.readdirSync(DIR)) {
    const p = path.join(DIR, f);
    if (Date.now() - fs.statSync(p).mtimeMs > TTL_MS) fs.rmSync(p, { force: true });
  }
  const id = crypto.randomUUID();
  fs.writeFileSync(path.join(DIR, `${id}.mp4`), Buffer.from(base64, 'base64'));
  return PREFIX + id;
}

export function loadClip(value: string): Buffer {
  if (!value.startsWith(PREFIX)) return Buffer.from(value, 'base64');
  const id = value.slice(PREFIX.length);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid clip reference.');
  const file = path.join(DIR, `${id}.mp4`);
  if (!fs.existsSync(file)) throw new Error('A scene clip has expired. Please generate the clips again.');
  return fs.readFileSync(file);
}
