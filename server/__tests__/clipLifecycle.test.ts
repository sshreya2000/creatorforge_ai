import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ClipStore,
  ClipValidationError,
  LocalDiskClipBackend,
  acquireClipsForJob,
  defaultClipStore,
  extractClipId,
  parseGcsBucketSpec,
  saveClip,
} from '../providers/clipStore';
import { enqueueRenderJob, getRenderJob } from '../render/jobQueue';
import type { RenderPipelineOutput } from '../render/ffmpegRenderer';
import type { StoryboardScene } from '../../src/types/studio';

function makeScene(order: number, clipRef?: string): StoryboardScene {
  return {
    id: `sc-${order}`,
    order,
    title: `Scene ${order} Title`,
    narrationText: 'Simple narration.',
    estimatedDurationSec: 4,
    visualType: 'title_intro',
    visualMode: 'ai_3d_video',
    visualDescription: 'A glowing box.',
    onScreenText: ['Box'],
    animationInstructions: 'Fade in',
    transition: 'fade',
    highlightKeywords: [],
    generatedClipBase64: clipRef,
    generatedClipMimeType: clipRef ? 'video/mp4' : undefined,
  };
}

function fakeRenderResult(dir: string): RenderPipelineOutput {
  fs.mkdirSync(dir, { recursive: true });
  const mp4Path = path.join(dir, 'output.mp4');
  fs.writeFileSync(mp4Path, Buffer.from('FAKE_MP4_OUTPUT'));
  return {
    mp4Path,
    srtPath: '',
    vttPath: '',
    wavPath: '',
    outputSizeBytes: 15,
    totalDurationSec: 4,
    renderDurationSec: 0.1,
    width: 1280,
    height: 720,
    fps: 30,
  };
}

async function waitForJobTerminal(jobId: string, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const job = getRenderJob(jobId);
    if (job && (job.status === 'completed' || job.status === 'failed')) {
      return job;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
}

test('1. Clip older than cleanup threshold is NOT deleted while leased by an active job', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-test-1-'));
  try {
    const store = new ClipStore(new LocalDiskClipBackend(dir));
    const clipRef = await store.saveClip(Buffer.from('video-bytes').toString('base64'));
    const clipId = extractClipId(clipRef)!;

    // Backdate mtime to 10 hours ago
    const filePath = path.join(dir, `${clipId}.mp4`);
    const tenHoursAgo = new Date(Date.now() - 10 * 60 * 60 * 1000);
    fs.utimesSync(filePath, tenHoursAgo, tenHoursAgo);

    // Lease clip for an active job
    store.acquireClipsForJob('job-active-1', [clipRef]);

    // Purge with 1-hour abandoned threshold -> must NOT delete leased clip
    const removed = await store.purgeAbandonedClips(60 * 60 * 1000);
    assert.equal(removed, 0);
    assert.equal(await store.hasClip(clipRef), true);

    // Once released, purge removes the aged clip
    await store.releaseJobClips('job-active-1', { deleteUnreferenced: false });
    const removedAfterRelease = await store.purgeAbandonedClips(60 * 60 * 1000);
    assert.equal(removedAfterRelease, 1);
    assert.equal(await store.hasClip(clipRef), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2. Clip remains accessible throughout a long-running render even when saveClip and purge run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-test-2-'));
  try {
    const store = new ClipStore(new LocalDiskClipBackend(dir));
    const clipRef = await store.saveClip(Buffer.from('long-render-clip').toString('base64'));
    const clipId = extractClipId(clipRef)!;

    const filePath = path.join(dir, `${clipId}.mp4`);
    const oldTime = new Date(Date.now() - 8 * 60 * 60 * 1000);
    fs.utimesSync(filePath, oldTime, oldTime);

    store.acquireClipsForJob('job-long', [clipRef]);

    // Simulate concurrent saveClip() and abandoned-clip GC during the render
    const otherRef = await store.saveClip(Buffer.from('other-clip').toString('base64'));
    await store.purgeAbandonedClips(60 * 60 * 1000);

    const loaded = await store.loadClip(clipRef);
    assert.equal(loaded.toString(), 'long-render-clip');
    assert.equal(await store.hasClip(otherRef), true);

    await store.releaseJobClips('job-long');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3. Completed render job cleans up its temporary clips', async () => {
  const clipRef = await saveClip(Buffer.from('completed-job-clip').toString('base64'));
  assert.equal(await defaultClipStore.hasClip(clipRef), true);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-fake-3-'));

  try {
    const job = enqueueRenderJob(
      {
        projectId: `proj-complete-${Date.now()}`,
        projectTitle: 'Completed Test',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1, clipRef)],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => fakeRenderResult(workDir)
    );

    const finalJob = await waitForJobTerminal(job.id);
    assert.equal(finalJob.status, 'completed');
    assert.equal(await defaultClipStore.hasClip(clipRef), false);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('4. Failed render job cleans up clips safely after retry exhaustion', async () => {
  const clipRef = await saveClip(Buffer.from('failed-job-clip').toString('base64'));
  let attempts = 0;

  const job = enqueueRenderJob(
    {
      projectId: `proj-fail-${Date.now()}`,
      projectTitle: 'Failed Test',
      aspectRatio: '16:9',
      visualStyle: 'Modern Technical Explainer',
      scenes: [makeScene(1, clipRef)],
      includeSubtitles: false,
      includeMusicBed: false,
    },
    async () => {
      attempts++;
      // Clip must still be readable on retry while job is active!
      const buf = await defaultClipStore.loadClip(clipRef);
      assert.equal(buf.toString(), 'failed-job-clip');
      throw new Error('Simulated FFmpeg failure');
    }
  );

  const finalJob = await waitForJobTerminal(job.id);
  assert.equal(finalJob.status, 'failed');
  assert.equal(attempts, 2); // 1 initial + 1 safe retry
  assert.equal(finalJob.retries, 1);
  assert.equal(await defaultClipStore.hasClip(clipRef), false);
});

test('5. Two concurrent render jobs cannot delete each other’s shared clips', async () => {
  const sharedClip = await saveClip(Buffer.from('shared-clip').toString('base64'));
  const exclusiveClipA = await saveClip(Buffer.from('clip-a').toString('base64'));
  const workDirA = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-fake-5a-'));
  const workDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-fake-5b-'));

  let releaseJobB!: () => void;
  const jobBGate = new Promise<void>((resolve) => {
    releaseJobB = resolve;
  });

  try {
    const jobA = enqueueRenderJob(
      {
        projectId: `proj-a-${Date.now()}`,
        projectTitle: 'Concurrent A',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1, sharedClip), makeScene(2, exclusiveClipA)],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => fakeRenderResult(workDirA)
    );

    const jobB = enqueueRenderJob(
      {
        projectId: `proj-b-${Date.now()}`,
        projectTitle: 'Concurrent B',
        aspectRatio: '16:9',
        visualStyle: 'Modern Technical Explainer',
        scenes: [makeScene(1, sharedClip)],
        includeSubtitles: false,
        includeMusicBed: false,
      },
      async () => {
        await jobBGate;
        const buf = await defaultClipStore.loadClip(sharedClip);
        assert.equal(buf.toString(), 'shared-clip');
        return fakeRenderResult(workDirB);
      }
    );

    // Wait for Job A to finish while Job B is still running
    const finishedA = await waitForJobTerminal(jobA.id);
    assert.equal(finishedA.status, 'completed');

    // Job A's exclusive clip is deleted, but sharedClip MUST remain for Job B
    assert.equal(await defaultClipStore.hasClip(exclusiveClipA), false);
    assert.equal(await defaultClipStore.hasClip(sharedClip), true);

    // Now let Job B finish; sharedClip should now be cleaned up
    releaseJobB();
    const finishedB = await waitForJobTerminal(jobB.id);
    assert.equal(finishedB.status, 'completed');
    assert.equal(await defaultClipStore.hasClip(sharedClip), false);
  } finally {
    fs.rmSync(workDirA, { recursive: true, force: true });
    fs.rmSync(workDirB, { recursive: true, force: true });
  }
});

test('6. Missing clips produce actionable errors identifying scene and clip ID', async () => {
  const missingRef = 'clipref:00000000-0000-4000-8000-000000000001';
  await assert.rejects(
    () => defaultClipStore.validateClipsForScenes([makeScene(3, missingRef)]),
    (err: unknown) => {
      assert.ok(err instanceof ClipValidationError);
      assert.match(err.message, /Scene 3/);
      assert.match(err.message, /Scene 3 Title/);
      assert.match(err.message, /00000000-0000-4000-8000-000000000001/);
      return true;
    }
  );
});

test('7. Cross-instance Cloud Run workflow: clip saved on instance A is readable by instance B', async () => {
  const sharedBucketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-gcs-sim-'));
  try {
    // Two separate ClipStore instances (simulating two Cloud Run instances) sharing a remote store
    const instanceA = new ClipStore(new LocalDiskClipBackend(sharedBucketDir));
    const instanceB = new ClipStore(new LocalDiskClipBackend(sharedBucketDir));

    const clipRef = await instanceA.saveClip(Buffer.from('cross-instance-mp4').toString('base64'));

    instanceB.acquireClipsForJob('job-remote', [clipRef]);
    const loaded = await instanceB.loadClip(clipRef);
    assert.equal(loaded.toString(), 'cross-instance-mp4');
    await instanceB.releaseJobClips('job-remote');

    assert.equal(await instanceA.hasClip(clipRef), false);

    // Verify GCS bucket spec parser handles both bucket names and gs:// URIs
    assert.deepEqual(parseGcsBucketSpec('my-bucket'), {
      bucket: 'my-bucket',
      prefix: 'creatorforge-clips/',
    });
    assert.deepEqual(parseGcsBucketSpec('gs://my-bucket/staging/'), {
      bucket: 'my-bucket',
      prefix: 'staging/creatorforge-clips/',
    });
  } finally {
    fs.rmSync(sharedBucketDir, { recursive: true, force: true });
  }
});
