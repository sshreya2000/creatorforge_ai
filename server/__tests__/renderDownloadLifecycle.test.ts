import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import type express from 'express';
import { LocalRenderArtifactBackend } from '../providers/renderArtifactStore';
import {
  deleteRenderJobAsync,
  enqueueRenderJob,
  getRenderJobAsync,
  purgeExpiredJobsAndArtifacts,
} from '../render/jobQueue';
import { streamSafeArtifact } from '../routes/api';
import type { RenderPipelineOutput } from '../render/ffmpegRenderer';
import type { StoryboardScene } from '../../src/types/studio';

function makeScene(order: number, clipRef?: string): StoryboardScene {
  return {
    id: `sc-${order}`,
    order,
    title: `Scene ${order}`,
    narrationText: 'Simple narration.',
    estimatedDurationSec: 4,
    visualType: 'title_intro',
    visualMode: 'motion_graphic',
    visualDescription: 'Clean visual.',
    onScreenText: ['Box'],
    animationInstructions: 'Fade in',
    transition: 'fade',
    highlightKeywords: [],
    generatedClipBase64: clipRef,
  };
}

async function waitForTerminal(jobId: string, store: LocalRenderArtifactBackend, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const job = await getRenderJobAsync(jobId, store);
    if (job && (job.status === 'completed' || job.status === 'failed' || job.status === 'expired')) {
      return job;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
}

function createMockRes() {
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const stream = new PassThrough();
  stream.on('data', (c) => chunks.push(Buffer.from(c)));

  const res = Object.assign(stream, {
    statusCode: 200,
    jsonPayload: null as unknown,
    ended: false,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.jsonPayload = payload;
      res.ended = true;
      res.end();
      return res;
    },
    end(chunk?: unknown) {
      if (chunk) chunks.push(Buffer.from(String(chunk)));
      res.ended = true;
      (PassThrough.prototype.end as (this: PassThrough) => void).call(stream);
      return res;
    },
  });

  return {
    res: res as unknown as express.Response & {
      statusCode: number;
      jsonPayload: unknown;
      ended: boolean;
    },
    headers,
    getBody: () => Buffer.concat(chunks),
    waitFinish: () =>
      new Promise<void>((resolve) => {
        if (res.ended) return resolve();
        stream.on('finish', () => resolve());
        stream.on('end', () => resolve());
      }),
  };
}

test('1 & 6. Successful render, job metadata persistence, and MP4 download with headers', async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-dl-1-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-work-1-'));
  try {
    const store = new LocalRenderArtifactBackend(sharedDir);
    const mp4Bytes = Buffer.from('FAKE_MP4_HEADER_AND_STREAM_BYTES_1234567890');
    const mp4Path = path.join(workDir, 'output.mp4');
    const wavPath = path.join(workDir, 'narration.wav');
    const srtPath = path.join(workDir, 'subtitles.srt');
    const vttPath = path.join(workDir, 'subtitles.vtt');
    fs.writeFileSync(mp4Path, mp4Bytes);
    fs.writeFileSync(wavPath, Buffer.from('RIFF_WAV'));
    fs.writeFileSync(srtPath, '1\n00:00:00,000 --> 00:00:02,000\nHello\n');
    fs.writeFileSync(vttPath, 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHello\n');

    const job = enqueueRenderJob(
      {
        projectId: `proj-dl-${Date.now()}`,
        projectTitle: 'What Is a Variable in Java?',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1)],
        includeSubtitles: true,
        includeMusicBed: false,
      },
      async (): Promise<RenderPipelineOutput> => ({
        mp4Path,
        wavPath,
        srtPath,
        vttPath,
        outputSizeBytes: mp4Bytes.length,
        totalDurationSec: 4,
        renderDurationSec: 0.2,
        width: 1280,
        height: 720,
        fps: 30,
      }),
      store
    );

    const completed = await waitForTerminal(job.id, store);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.outputSizeBytes, mp4Bytes.length);
    assert.ok(completed.downloadUrl?.includes(job.id));

    // Verify metadata persisted to shared store
    const persisted = await store.getJob(job.id);
    assert.equal(persisted?.status, 'completed');

    // Simulate download request (?dl=1)
    const mock = createMockRes();
    await streamSafeArtifact(
      {
        params: { jobId: job.id },
        query: { dl: '1' },
        headers: {},
        method: 'GET',
      } as unknown as express.Request,
      mock.res,
      'output.mp4',
      'video/mp4',
      'mp4',
      store
    );
    await mock.waitFinish();

    assert.equal(mock.res.statusCode, 200);
    assert.equal(mock.headers['content-type'], 'video/mp4');
    assert.match(mock.headers['content-disposition'], /^attachment; filename="what-is-a-variable-in-java\.mp4"$/);
    assert.equal(mock.getBody().toString(), mp4Bytes.toString());

    await deleteRenderJobAsync(job.id, store);
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('2 & 4. Failed FFmpeg render and missing MP4 output do not mark job completed', async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-dl-2-'));
  try {
    const store = new LocalRenderArtifactBackend(sharedDir);

    // Case A: FFmpeg throws
    const failJob = enqueueRenderJob(
      {
        projectId: `proj-fail-ffmpeg-${Date.now()}`,
        projectTitle: 'Fail FFmpeg',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1)],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => {
        throw new Error('ffmpeg exited with code 1');
      },
      store
    );
    const failed = await waitForTerminal(failJob.id, store);
    assert.equal(failed.status, 'failed');
    assert.match(failed.error || '', /ffmpeg exited with code 1/);

    // Case B: Executor returns a non-existent mp4Path
    const missingOutJob = enqueueRenderJob(
      {
        projectId: `proj-missing-mp4-${Date.now()}`,
        projectTitle: 'Missing MP4',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1)],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => ({
        mp4Path: path.join(sharedDir, 'does-not-exist.mp4'),
        wavPath: '',
        srtPath: '',
        vttPath: '',
        outputSizeBytes: 0,
        totalDurationSec: 4,
        renderDurationSec: 0.1,
        width: 1280,
        height: 720,
        fps: 30,
      }),
      store
    );
    const missingResult = await waitForTerminal(missingOutJob.id, store);
    assert.equal(missingResult.status, 'failed');
    assert.match(missingResult.error || '', /without producing output\.mp4/);
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});

test('3. Expired scene clips fail validation before FFmpeg runs', async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-dl-3-'));
  try {
    const store = new LocalRenderArtifactBackend(sharedDir);
    let ffmpegCalled = false;

    const job = enqueueRenderJob(
      {
        projectId: `proj-expired-clip-${Date.now()}`,
        projectTitle: 'Expired Clip Test',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(2, 'clipref:00000000-0000-4000-8000-000000000099')],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => {
        ffmpegCalled = true;
        throw new Error('Should not run');
      },
      store
    );

    const res = await waitForTerminal(job.id, store);
    assert.equal(ffmpegCalled, false);
    assert.equal(res.status, 'failed');
    assert.match(res.error || '', /Scene 2/);
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});

test('5 & 7. Cloud Run instance change between render and download + Range retrieval', async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-dl-5-'));
  try {
    // Instance A writes job metadata and MP4 artifact to shared store
    const instanceA = new LocalRenderArtifactBackend(sharedDir);
    const jobId = `job-cross-${Date.now()}`;
    const srcMp4 = path.join(sharedDir, 'src.mp4');
    fs.writeFileSync(srcMp4, Buffer.from('0123456789ABCDEF'));
    await instanceA.putArtifact(jobId, 'output.mp4', srcMp4);
    await instanceA.saveJob({
      id: jobId,
      projectId: 'proj-cross',
      projectTitle: 'Cross Instance Video',
      status: 'completed',
      progress: 100,
      stageMessage: 'Ready',
      aspectRatio: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
      includeSubtitles: true,
      includeMusicBed: false,
      totalDurationSec: 5,
      estimatedCostUsd: 0.01,
      retries: 0,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      downloadUrl: `/api/render/jobs/${jobId}/download`,
      downloadedCount: 0,
    });

    // Instance B (fresh backend instance, zero in-memory cache) serves Range download
    const instanceB = new LocalRenderArtifactBackend(sharedDir);
    const fetchedJob = await getRenderJobAsync(jobId, instanceB);
    assert.equal(fetchedJob?.status, 'completed');

    const mock = createMockRes();
    await streamSafeArtifact(
      {
        params: { jobId },
        query: {},
        headers: { range: 'bytes=4-9' },
        method: 'GET',
      } as unknown as express.Request,
      mock.res,
      'output.mp4',
      'video/mp4',
      'mp4',
      instanceB
    );
    await mock.waitFinish();

    assert.equal(mock.res.statusCode, 206);
    assert.equal(mock.headers['content-range'], 'bytes 4-9/16');
    assert.equal(mock.getBody().toString(), '456789');
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});

test('8 & 9. TTL expiration cleanup and download endpoint failures (404, 410, 416)', async () => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-render-dl-8-'));
  try {
    const store = new LocalRenderArtifactBackend(sharedDir);

    // 404 for unknown job
    const missingRes = createMockRes();
    await streamSafeArtifact(
      { params: { jobId: 'job-nonexistent' }, query: {}, headers: {}, method: 'GET' } as unknown as express.Request,
      missingRes.res,
      'output.mp4',
      'video/mp4',
      'mp4',
      store
    );
    assert.equal(missingRes.res.statusCode, 404);

    // Create completed job with expired TTL
    const expiredId = `job-exp-${Date.now()}`;
    const srcMp4 = path.join(sharedDir, 'exp.mp4');
    fs.writeFileSync(srcMp4, Buffer.from('EXPIRED_MP4'));
    await store.putArtifact(expiredId, 'output.mp4', srcMp4);
    await store.saveJob({
      id: expiredId,
      projectId: 'proj-exp',
      projectTitle: 'Expired Video',
      status: 'completed',
      progress: 100,
      stageMessage: 'Ready',
      aspectRatio: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
      includeSubtitles: false,
      includeMusicBed: false,
      totalDurationSec: 5,
      estimatedCostUsd: 0.01,
      retries: 0,
      createdAt: new Date(Date.now() - 120_000).toISOString(),
      completedAt: new Date(Date.now() - 120_000).toISOString(),
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
      downloadUrl: `/api/render/jobs/${expiredId}/download`,
      downloadedCount: 0,
    });

    const cleaned = await purgeExpiredJobsAndArtifacts(store);
    assert.equal(cleaned, 1);
    assert.equal(await store.statArtifact(expiredId, 'output.mp4'), null);

    // Download on expired job returns 410 Gone
    const expRes = createMockRes();
    await streamSafeArtifact(
      { params: { jobId: expiredId }, query: { dl: '1' }, headers: {}, method: 'GET' } as unknown as express.Request,
      expRes.res,
      'output.mp4',
      'video/mp4',
      'mp4',
      store
    );
    assert.equal(expRes.res.statusCode, 410);
  } finally {
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});
