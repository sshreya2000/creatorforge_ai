import crypto from 'crypto';
import fs from 'fs';
import { ASPECT_DIMENSIONS, SERVER_CONFIG } from '../config';
import { logRenderEvent } from '../lib/logger';
import {
  acquireClipsForJob,
  ClipValidationError,
  purgeAbandonedClips,
  releaseJobClips,
  validateClipsForScenes,
} from '../providers/clipStore';
import {
  defaultRenderArtifactStore,
  type ArtifactFilename,
  type RenderArtifactBackend,
} from '../providers/renderArtifactStore';
import { cleanupJobDirectory, purgeExpiredTempDirs } from '../providers/storageProvider';
import { renderVideoWithFfmpeg, type RenderPipelineInput, type RenderPipelineOutput } from './ffmpegRenderer';
import { estimateRenderCost } from '../../src/lib/cost';
import type { AspectRatio, RenderEngine, RenderJob, StoryboardScene, VisualStyle } from '../../src/types/studio';

const jobs = new Map<string, RenderJob>();
let activeRenders = 0;

export async function purgeExpiredJobsAndArtifacts(
  store: RenderArtifactBackend = defaultRenderArtifactStore,
  now: number = Date.now()
): Promise<number> {
  let cleaned = 0;
  const allJobs = await store.listJobs().catch(() => Array.from(jobs.values()));

  for (const job of allJobs) {
    if (job.status === 'completed' && job.expiresAt && new Date(job.expiresAt).getTime() < now) {
      cleanupJobDirectory(job.id);
      await store.deleteJobArtifacts(job.id).catch(() => {});
      const expired: RenderJob = {
        ...job,
        status: 'expired',
        stageMessage: 'Temporary file expired and deleted (zero permanent storage)',
        downloadUrl: undefined,
      };
      jobs.set(job.id, expired);
      await store.saveJob(expired).catch(() => {});
      logRenderEvent('INFO', 'cleanup.expired', {
        jobId: job.id,
        projectId: job.projectId,
        backend: store.kind,
      });
      cleaned++;
    } else if (
      (job.status === 'expired' || job.status === 'failed') &&
      now - new Date(job.createdAt).getTime() > SERVER_CONFIG.defaultRenderTtlMs * 2
    ) {
      cleanupJobDirectory(job.id);
      await store.deleteJobArtifacts(job.id).catch(() => {});
      await store.deleteJob(job.id).catch(() => {});
      jobs.delete(job.id);
    }
  }

  purgeExpiredTempDirs(SERVER_CONFIG.defaultRenderTtlMs);
  await purgeAbandonedClips(SERVER_CONFIG.clipAbandonedTtlMs);
  return cleaned;
}

// Periodic GC so ephemeral renders and abandoned clips never accumulate
const gcTimer = setInterval(() => {
  void purgeExpiredJobsAndArtifacts(defaultRenderArtifactStore);
}, SERVER_CONFIG.clipGcIntervalMs);
if (gcTimer.unref) gcTimer.unref();

export function listRenderJobs(): RenderJob[] {
  return Array.from(jobs.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function listRenderJobsAsync(
  store: RenderArtifactBackend = defaultRenderArtifactStore
): Promise<RenderJob[]> {
  const remoteJobs = await store.listJobs().catch(() => []);
  for (const rj of remoteJobs) {
    const local = jobs.get(rj.id);
    if (!local || new Date(rj.completedAt || rj.createdAt).getTime() >= new Date(local.completedAt || local.createdAt).getTime()) {
      jobs.set(rj.id, rj);
    }
  }
  return listRenderJobs();
}

export function getRenderJob(jobId: string): RenderJob | undefined {
  return jobs.get(jobId);
}

export async function getRenderJobAsync(
  jobId: string,
  store: RenderArtifactBackend = defaultRenderArtifactStore
): Promise<RenderJob | undefined> {
  let job = jobs.get(jobId) || (await store.getJob(jobId).catch(() => null)) || undefined;
  if (!job) return undefined;

  if (job.status === 'completed' && job.expiresAt && Date.now() > new Date(job.expiresAt).getTime()) {
    cleanupJobDirectory(jobId);
    await store.deleteJobArtifacts(jobId).catch(() => {});
    job = {
      ...job,
      status: 'expired',
      stageMessage: 'Temporary file expired and deleted (zero permanent storage)',
      downloadUrl: undefined,
    };
    jobs.set(jobId, job);
    await store.saveJob(job).catch(() => {});
    logRenderEvent('INFO', 'cleanup.expired', { jobId, projectId: job.projectId, backend: store.kind });
  } else {
    jobs.set(jobId, job);
  }
  return job;
}

export function deleteRenderJob(jobId: string): boolean {
  const job = jobs.get(jobId);
  cleanupJobDirectory(jobId);
  void releaseJobClips(jobId, { deleteUnreferenced: true });
  void defaultRenderArtifactStore.deleteJobArtifacts(jobId).catch(() => {});
  void defaultRenderArtifactStore.deleteJob(jobId).catch(() => {});
  if (!job) return false;
  jobs.delete(jobId);
  logRenderEvent('INFO', 'cleanup.deleted', { jobId, projectId: job.projectId });
  return true;
}

export async function deleteRenderJobAsync(
  jobId: string,
  store: RenderArtifactBackend = defaultRenderArtifactStore
): Promise<boolean> {
  const job = jobs.get(jobId) || (await store.getJob(jobId).catch(() => null));
  cleanupJobDirectory(jobId);
  await releaseJobClips(jobId, { deleteUnreferenced: true });
  await store.deleteJobArtifacts(jobId).catch(() => {});
  await store.deleteJob(jobId).catch(() => {});
  jobs.delete(jobId);
  logRenderEvent('INFO', 'cleanup.deleted', { jobId, projectId: job?.projectId });
  return Boolean(job);
}

export function incrementDownloadCount(jobId: string): void {
  const job = jobs.get(jobId);
  if (job) {
    job.downloadedCount = (job.downloadedCount || 0) + 1;
    void defaultRenderArtifactStore.saveJob(job).catch(() => {});
  }
}

export async function incrementDownloadCountAsync(
  jobId: string,
  store: RenderArtifactBackend = defaultRenderArtifactStore
): Promise<void> {
  const job = await getRenderJobAsync(jobId, store);
  if (job) {
    job.downloadedCount = (job.downloadedCount || 0) + 1;
    jobs.set(jobId, job);
    await store.saveJob(job).catch(() => {});
  }
}

export interface CreateRenderJobInput {
  projectId: string;
  projectTitle: string;
  topic?: string;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  scenes: StoryboardScene[];
  includeSubtitles: boolean;
  includeMusicBed: boolean;
  includeSfx?: boolean;
  cinematicTransitions?: boolean;
  renderEngine?: RenderEngine;
  qaEnabled?: boolean;
  subtitlePosition?: 'bottom' | 'center-lower';
  subtitleFontScale?: number;
}

export type RenderExecutor = (input: RenderPipelineInput) => Promise<RenderPipelineOutput>;

async function uploadAndVerifyArtifacts(
  jobId: string,
  projectId: string,
  result: RenderPipelineOutput,
  store: RenderArtifactBackend
): Promise<number> {
  if (!fs.existsSync(result.mp4Path)) {
    throw new Error('FFmpeg completed without producing output.mp4.');
  }
  const mp4Stat = fs.statSync(result.mp4Path);
  if (mp4Stat.size <= 0) {
    throw new Error('FFmpeg produced an empty output.mp4 file.');
  }

  const uploads: Array<{ filename: ArtifactFilename; localPath: string; contentType: string }> = [
    { filename: 'output.mp4', localPath: result.mp4Path, contentType: 'video/mp4' },
  ];
  if (result.wavPath && fs.existsSync(result.wavPath)) {
    uploads.push({ filename: 'narration.wav', localPath: result.wavPath, contentType: 'audio/wav' });
  }
  if (result.srtPath && fs.existsSync(result.srtPath)) {
    uploads.push({
      filename: 'subtitles.srt',
      localPath: result.srtPath,
      contentType: 'application/x-subrip; charset=utf-8',
    });
  }
  if (result.vttPath && fs.existsSync(result.vttPath)) {
    uploads.push({
      filename: 'subtitles.vtt',
      localPath: result.vttPath,
      contentType: 'text/vtt; charset=utf-8',
    });
  }

  for (const item of uploads) {
    await store.putArtifact(jobId, item.filename, item.localPath, item.contentType);
  }

  const verified = await store.statArtifact(jobId, 'output.mp4');
  if (!verified || verified.sizeBytes <= 0) {
    throw new Error('Rendered MP4 failed storage verification after upload.');
  }

  logRenderEvent('INFO', 'render.artifact_upload', {
    jobId,
    projectId,
    backend: store.kind,
    sizeBytes: verified.sizeBytes,
    artifactCount: uploads.length,
  });

  if (store.kind === 'gcs') {
    cleanupJobDirectory(jobId);
  }

  return verified.sizeBytes;
}

export function enqueueRenderJob(
  input: CreateRenderJobInput,
  executor: RenderExecutor = renderVideoWithFfmpeg,
  store: RenderArtifactBackend = defaultRenderArtifactStore
): RenderJob {
  const existing = Array.from(jobs.values()).find(
    (j) =>
      j.projectId === input.projectId &&
      ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(j.status)
  );
  if (existing) {
    return existing;
  }

  if (activeRenders >= SERVER_CONFIG.maxConcurrentRenders) {
    throw new Error('Render queue is busy with another video. Please wait a few seconds and retry.');
  }

  const totalDurationSec = Number(
    input.scenes
      .reduce((acc, s) => acc + Math.max(3, s.actualAudioDurationSec ?? s.estimatedDurationSec), 0)
      .toFixed(1)
  );
  const dims = ASPECT_DIMENSIONS[input.aspectRatio];
  const { estimatedCostUsd } = estimateRenderCost(totalDurationSec, input.aspectRatio);
  const jobId = `job-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const job: RenderJob = {
    id: jobId,
    projectId: input.projectId,
    projectTitle: input.projectTitle,
    status: 'queued',
    progress: 3,
    stageMessage: 'Initializing ephemeral FFmpeg render workspace',
    aspectRatio: input.aspectRatio,
    width: dims.width,
    height: dims.height,
    fps: 24,
    includeSubtitles: input.includeSubtitles,
    includeMusicBed: input.includeMusicBed,
    totalDurationSec,
    estimatedCostUsd,
    retries: 0,
    createdAt: new Date().toISOString(),
    downloadedCount: 0,
    renderEngine: input.renderEngine || 'hybrid-3d-svg',
  };

  jobs.set(jobId, job);
  activeRenders++;
  acquireClipsForJob(
    jobId,
    input.scenes.map((s) => s.generatedClipBase64)
  );
  void store.saveJob(job).catch(() => {});
  logRenderEvent('INFO', 'render.enqueued', {
    jobId,
    projectId: input.projectId,
    sceneCount: input.scenes.length,
    renderEngine: job.renderEngine,
    backend: store.kind,
  });

  // Fire async background render without blocking HTTP response
  void (async () => {
    let lastStagePersisted = '';
    const onProgress: RenderPipelineInput['onProgress'] = (progress, stage, message) => {
      const current = jobs.get(jobId);
      if (current) {
        current.progress = progress;
        current.status = stage;
        current.stageMessage = message;
        if (stage !== lastStagePersisted) {
          lastStagePersisted = stage;
          void store.saveJob({ ...current }).catch(() => {});
        }
      }
    };

    try {
      await validateClipsForScenes(input.scenes);
      logRenderEvent('INFO', 'render.ffmpeg_start', {
        jobId,
        projectId: input.projectId,
        aspectRatio: input.aspectRatio,
      });

      const runOnce = () =>
        executor({
          jobId,
          projectTitle: input.projectTitle,
          topic: input.topic,
          aspectRatio: input.aspectRatio,
          visualStyle: input.visualStyle,
          scenes: input.scenes,
          includeSubtitles: input.includeSubtitles,
          includeMusicBed: input.includeMusicBed,
          includeSfx: input.includeSfx,
          cinematicTransitions: input.cinematicTransitions,
          renderEngine: input.renderEngine,
          qaEnabled: input.qaEnabled,
          subtitlePosition: input.subtitlePosition,
          subtitleFontScale: input.subtitleFontScale,
          onProgress,
        });

      let result: RenderPipelineOutput;
      try {
        result = await runOnce();
      } catch (firstErr) {
        if (firstErr instanceof ClipValidationError) {
          throw firstErr;
        }
        const current = jobs.get(jobId);
        if (current) {
          current.retries += 1;
          current.stageMessage = 'Retrying render after transient error...';
          void store.saveJob({ ...current }).catch(() => {});
        }
        logRenderEvent('WARNING', 'render.retry', {
          jobId,
          projectId: input.projectId,
          error: firstErr instanceof Error ? firstErr.message : String(firstErr),
        });
        result = await runOnce();
      }

      logRenderEvent('INFO', 'render.ffmpeg_complete', {
        jobId,
        projectId: input.projectId,
        renderDurationSec: result.renderDurationSec,
        outputSizeBytes: result.outputSizeBytes,
      });

      const verifiedBytes = await uploadAndVerifyArtifacts(jobId, input.projectId, result, store);

      const completedJob = jobs.get(jobId);
      if (completedJob) {
        completedJob.status = 'completed';
        completedJob.progress = 100;
        completedJob.stageMessage = 'Ready to preview and download (ephemeral — auto-cleaned after TTL)';
        completedJob.outputSizeBytes = verifiedBytes;
        completedJob.totalDurationSec = result.totalDurationSec;
        completedJob.renderDurationSec = result.renderDurationSec;
        completedJob.width = result.width;
        completedJob.height = result.height;
        completedJob.fps = result.fps;
        completedJob.qaSummary = result.qaSummary;
        completedJob.completedAt = new Date().toISOString();
        completedJob.expiresAt = new Date(Date.now() + SERVER_CONFIG.defaultRenderTtlMs).toISOString();
        completedJob.downloadUrl = `/api/render/jobs/${jobId}/download`;
        await store.saveJob(completedJob);
        logRenderEvent('INFO', 'render.completed', {
          jobId,
          projectId: input.projectId,
          expiresAt: completedJob.expiresAt,
          outputSizeBytes: verifiedBytes,
        });
      }
    } catch (err) {
      cleanupJobDirectory(jobId);
      await store.deleteJobArtifacts(jobId).catch(() => {});
      const errorMessage = err instanceof Error ? err.message : 'Unexpected FFmpeg rendering failure.';
      const failedJob = jobs.get(jobId);
      if (failedJob) {
        failedJob.status = 'failed';
        failedJob.error = errorMessage;
        failedJob.stageMessage = 'Render failed — temporary files cleaned up';
        await store.saveJob(failedJob).catch(() => {});
      }
      logRenderEvent('ERROR', 'render.failed', {
        jobId,
        projectId: input.projectId,
        error: errorMessage,
        stack: err instanceof Error ? err.stack : undefined,
      });
    } finally {
      await releaseJobClips(jobId, { deleteUnreferenced: true });
      activeRenders = Math.max(0, activeRenders - 1);
    }
  })();

  return job;
}
