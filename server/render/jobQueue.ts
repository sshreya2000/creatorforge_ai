import crypto from 'crypto';
import { ASPECT_DIMENSIONS, SERVER_CONFIG } from '../config';
import {
  acquireClipsForJob,
  ClipValidationError,
  purgeAbandonedClips,
  releaseJobClips,
  validateClipsForScenes,
} from '../providers/clipStore';
import { cleanupJobDirectory, purgeExpiredTempDirs } from '../providers/storageProvider';
import { renderVideoWithFfmpeg, type RenderPipelineInput, type RenderPipelineOutput } from './ffmpegRenderer';
import { estimateRenderCost } from '../../src/lib/cost';
import type { AspectRatio, RenderEngine, RenderJob, StoryboardScene, VisualStyle } from '../../src/types/studio';

const jobs = new Map<string, RenderJob>();
let activeRenders = 0;

// Periodic GC so ephemeral renders and abandoned clips never accumulate on disk
const gcTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (job.expiresAt && new Date(job.expiresAt).getTime() < now && job.status === 'completed') {
      cleanupJobDirectory(id);
      job.status = 'expired';
      job.stageMessage = 'Temporary file expired and deleted (zero permanent storage)';
      job.downloadUrl = undefined;
    }
  }
  purgeExpiredTempDirs(SERVER_CONFIG.defaultRenderTtlMs);
  void purgeAbandonedClips(SERVER_CONFIG.clipAbandonedTtlMs);
}, SERVER_CONFIG.clipGcIntervalMs);
if (gcTimer.unref) gcTimer.unref();

export function listRenderJobs(): RenderJob[] {
  return Array.from(jobs.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getRenderJob(jobId: string): RenderJob | undefined {
  return jobs.get(jobId);
}

export function deleteRenderJob(jobId: string): boolean {
  const job = jobs.get(jobId);
  cleanupJobDirectory(jobId);
  void releaseJobClips(jobId, { deleteUnreferenced: true });
  if (!job) return false;
  jobs.delete(jobId);
  return true;
}

export function incrementDownloadCount(jobId: string): void {
  const job = jobs.get(jobId);
  if (job) {
    job.downloadedCount = (job.downloadedCount || 0) + 1;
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

export function enqueueRenderJob(
  input: CreateRenderJobInput,
  executor: RenderExecutor = renderVideoWithFfmpeg
): RenderJob {
  // Prevent duplicate active render jobs for the same project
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

  // Fire async background render without blocking HTTP response
  void (async () => {
    try {
      await validateClipsForScenes(input.scenes);

      let result: RenderPipelineOutput;
      try {
        result = await executor({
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
          onProgress: (progress, stage, message) => {
            const current = jobs.get(jobId);
            if (current) {
              current.progress = progress;
              current.status = stage;
              current.stageMessage = message;
            }
          },
        });
      } catch (firstErr) {
        if (firstErr instanceof ClipValidationError) {
          throw firstErr;
        }
        // Safe single retry while clips remain leased
        const current = jobs.get(jobId);
        if (current) {
          current.retries += 1;
          current.stageMessage = 'Retrying render after transient error...';
        }
        result = await executor({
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
          onProgress: (progress, stage, message) => {
            const j = jobs.get(jobId);
            if (j) {
              j.progress = progress;
              j.status = stage;
              j.stageMessage = message;
            }
          },
        });
      }

      const completedJob = jobs.get(jobId);
      if (completedJob) {
        completedJob.status = 'completed';
        completedJob.progress = 100;
        completedJob.stageMessage = 'Ready to preview and download (ephemeral — auto-cleaned after TTL)';
        completedJob.outputSizeBytes = result.outputSizeBytes;
        completedJob.totalDurationSec = result.totalDurationSec;
        completedJob.renderDurationSec = result.renderDurationSec;
        completedJob.width = result.width;
        completedJob.height = result.height;
        completedJob.fps = result.fps;
        completedJob.qaSummary = result.qaSummary;
        completedJob.completedAt = new Date().toISOString();
        completedJob.expiresAt = new Date(Date.now() + SERVER_CONFIG.defaultRenderTtlMs).toISOString();
        completedJob.downloadUrl = `/api/render/jobs/${jobId}/download`;
      }
    } catch (err) {
      cleanupJobDirectory(jobId);
      const failedJob = jobs.get(jobId);
      if (failedJob) {
        failedJob.status = 'failed';
        failedJob.error = err instanceof Error ? err.message : 'Unexpected FFmpeg rendering failure.';
        failedJob.stageMessage = 'Render failed — temporary files cleaned up';
      }
    } finally {
      await releaseJobClips(jobId, { deleteUnreferenced: true });
      activeRenders = Math.max(0, activeRenders - 1);
    }
  })();

  return job;
}
