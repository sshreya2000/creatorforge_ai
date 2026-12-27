import express from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { getProviderRuntimeInfo, SERVER_CONFIG } from '../config';
import { generateEducationalScript, generateStoryboardFromScript } from '../providers/aiProvider';
import { synthesizeNarration } from '../providers/ttsProvider';
import { getTempStorageStats, resolveSafeJobDir } from '../providers/storageProvider';
import {
  buildCharacterConsistencyPrompt,
  generatePresenterReferenceImage,
  getActivePresenter,
  setPresenterReferenceCache,
} from '../providers/presenter';
import { generateSceneImage } from '../providers/sceneImage';
import { ClipValidationError, saveClip, validateClipsForScenes } from '../providers/clipStore';
import { generateAi3dVideoClip } from '../providers/videoProvider';
import {
  deleteRenderJobAsync,
  enqueueRenderJob,
  getRenderJobAsync,
  incrementDownloadCountAsync,
  listRenderJobs,
  listRenderJobsAsync,
} from '../render/jobQueue';
import {
  defaultRenderArtifactStore,
  type ArtifactFilename,
  type RenderArtifactBackend,
} from '../providers/renderArtifactStore';
import { logRenderEvent } from '../lib/logger';
import { buildSceneSvg } from '../render/svgSceneBuilder';
import { buildSubtitleCues, generateSrt, generateVtt } from '../../src/lib/subtitles';
import type { StoryboardScene, VisualStyle } from '../../src/types/studio';

const router = express.Router();

// Simple in-memory rate limiter for AI/TTS/Render endpoints
const requestHits = new Map<string, number[]>();
function rateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const key = req.ip || 'local';
  const now = Date.now();
  const windowStart = now - SERVER_CONFIG.rateLimitWindowMs;
  const hits = (requestHits.get(key) || []).filter((t) => t > windowStart);
  if (hits.length >= SERVER_CONFIG.rateLimitMaxRequests) {
    res.status(429).json({ ok: false, error: 'Too many requests. Please slow down and retry shortly.' });
    return;
  }
  hits.push(now);
  requestHits.set(key, hits);
  next();
}

const scriptRequestSchema = z.object({
  title: z.string().min(2).max(160),
  topic: z.string().min(4).max(1200),
  customPrompt: z.string().max(2500).optional(),
  category: z.enum([
    'Artificial Intelligence',
    'Java & Backend Engineering',
    'Cloud & DevOps',
    'System Design',
  ]),
  targetAudience: z.string().min(2).max(200),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']),
  language: z.string().min(2).max(40).default('English'),
  videoType: z.enum(['YouTube Long Video', 'YouTube Short', 'Instagram Reel']),
  targetDurationSec: z.number().min(20).max(600),
  action: z.enum(['generate', 'regenerate', 'rewrite', 'shorten', 'expand', 'improve']).optional(),
  existingScript: z.string().max(15000).optional(),
});

const storyboardRequestSchema = z.object({
  title: z.string().min(2).max(160),
  topic: z.string().min(4).max(1200),
  category: z.enum([
    'Artificial Intelligence',
    'Java & Backend Engineering',
    'Cloud & DevOps',
    'System Design',
  ]),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']),
  visualStyle: z.string().min(2).max(80),
  scriptText: z.string().min(20).max(15000),
  targetSceneCount: z.number().min(4).max(24).optional(),
});

const ttsRequestSchema = z.object({
  text: z.string().min(2).max(3500),
  voice: z.enum(['Kore', 'Zephyr', 'Aoede', 'Leda', 'Sulafat']).default('Kore'),
  style: z.string().max(300).optional(),
  language: z.string().max(40).optional(),
});

const sceneSchema = z.object({
  id: z.string().min(1).max(100),
  order: z.number(),
  title: z.string().min(1).max(200),
  narrationText: z.string().max(4000),
  estimatedDurationSec: z.number().min(2).max(120),
  actualAudioDurationSec: z.number().min(0.5).max(180).optional(),
  visualType: z.enum([
    'title_intro',
    'animated_text',
    'code_walkthrough',
    'architecture_diagram',
    'flowchart',
    'api_request_response',
    'database_interaction',
    'comparison',
    'step_by_step',
    'animated_icons',
    'conclusion',
  ]),
  visualDescription: z.string().max(1000).default(''),
  onScreenText: z.array(z.string().max(300)).max(6).default([]),
  animationInstructions: z.string().max(500).default(''),
  transition: z.enum(['fade', 'slideleft', 'slideright', 'wipeleft', 'smoothleft']).default('fade'),
  highlightKeywords: z.array(z.string().max(80)).max(12).default([]),
  codeBlock: z
    .object({
      language: z.string().max(40),
      filename: z.string().max(120).optional(),
      code: z.string().max(4000),
      highlightLines: z.array(z.number()).max(40),
      annotations: z.array(z.object({ line: z.number(), text: z.string().max(180) })).optional(),
    })
    .optional(),
  diagram: z
    .object({
      nodes: z.array(
        z.object({
          id: z.string().max(60),
          label: z.string().max(80),
          sublabel: z.string().max(80).optional(),
          role: z.enum(['client', 'gateway', 'service', 'cache', 'database', 'queue', 'ai', 'external']),
          col: z.number().min(0).max(12),
          row: z.number().min(0).max(12),
        })
      ),
      edges: z.array(
        z.object({
          from: z.string().max(60),
          to: z.string().max(60),
          label: z.string().max(80).optional(),
          style: z.enum(['solid', 'dashed']).optional(),
          animated: z.boolean().optional(),
        })
      ),
    })
    .optional(),
  apiExample: z
    .object({
      method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']),
      endpoint: z.string().max(200),
      requestHeaders: z.array(z.string()).optional(),
      requestBody: z.string().max(2000).optional(),
      statusCode: z.number(),
      responseBody: z.string().max(2000),
    })
    .optional(),
  comparison: z
    .object({
      leftTitle: z.string().max(120),
      leftPoints: z.array(z.string().max(250)),
      rightTitle: z.string().max(120),
      rightPoints: z.array(z.string().max(250)),
    })
    .optional(),
  steps: z
    .array(
      z.object({
        number: z.number(),
        title: z.string().max(120),
        detail: z.string().max(300),
      })
    )
    .optional(),
  audioBase64: z.string().max(12_000_000).optional(),
  audioMimeType: z.string().max(60).optional(),
  videoPrompt: z.string().max(4000).optional(),
  cameraMovement: z.string().max(500).optional(),
  environmentDescription: z.string().max(1000).optional(),
  characterAction: z.string().max(600).optional(),
  transitionToNext: z.string().max(400).optional(),
  soundEffects: z.array(z.string().max(120)).max(6).optional(),
  kidFriendlyAnalogy: z.string().max(600).optional(),
  visualMode: z.enum(['ai_3d_video', 'motion_graphic', 'code_overlay']).optional(),
  sceneImageApproved: z.boolean().optional(),
  generatedClipBase64: z.string().max(45_000_000).optional(),
  generatedClipMimeType: z.string().max(60).optional(),
});

const renderRequestSchema = z.object({
  projectId: z.string().min(1).max(120),
  projectTitle: z.string().min(1).max(180),
  topic: z.string().max(1200).optional(),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']),
  visualStyle: z.enum([
    'Modern Technical Explainer',
    'Blueprint Architecture',
    'Code Walkthrough Focus',
    'High-Contrast Editorial',
  ]),
  scenes: z.array(sceneSchema).min(1).max(30),
  includeSubtitles: z.boolean().default(true),
  includeMusicBed: z.boolean().default(true),
  includeSfx: z.boolean().optional(),
  cinematicTransitions: z.boolean().optional(),
  renderEngine: z.enum(['ai-3d-video', 'hybrid-3d-svg', 'svg-fast']).optional(),
  qaEnabled: z.boolean().optional(),
  subtitlePosition: z.enum(['bottom', 'center-lower']).optional(),
  subtitleFontScale: z.number().min(0.75).max(1.4).optional(),
});

function handleApiError(res: express.Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      ok: false,
      error: `Invalid request data: ${err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ')}`,
    });
    return;
  }
  if (err instanceof ClipValidationError) {
    res.status(400).json({ ok: false, error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(500).json({ ok: false, error: message });
}

// Runtime info & ephemeral temp storage summary
router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    data: {
      ...getProviderRuntimeInfo(),
      tempStorage: getTempStorageStats(),
      activeJobs: listRenderJobs().length,
    },
  });
});

// Generate or revise educational script via Vertex AI / Gemini Interactions API
router.post('/ai/script', rateLimit, async (req, res) => {
  try {
    const input = scriptRequestSchema.parse(req.body);
    const script = await generateEducationalScript(input);
    res.json({ ok: true, data: script });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Generate structured JSON storyboard from script
router.post('/ai/storyboard', rateLimit, async (req, res) => {
  try {
    const input = storyboardRequestSchema.parse(req.body);
    const storyboard = await generateStoryboardFromScript(input);
    res.json({ ok: true, data: storyboard });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Generate real WAV voiceover narration for a single scene or preview
router.post('/tts/generate', rateLimit, async (req, res) => {
  try {
    const input = ttsRequestSchema.parse(req.body);
    const result = await synthesizeNarration(input);
    res.json({ ok: true, data: result });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Permanent 3D Female Presenter ("Maya") profile & reference image
router.get('/presenter', (_req, res) => {
  res.json({ ok: true, data: getActivePresenter() });
});

router.post('/presenter/reference', rateLimit, async (req, res) => {
  try {
    const body = z
      .object({
        forceRegenerate: z.boolean().optional(),
        customAppearanceNote: z.string().max(500).optional(),
      })
      .parse(req.body || {});
    const presenter = await generatePresenterReferenceImage(body);
    res.json({ ok: true, data: presenter });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Generate a single scene opening-frame image using the presenter reference
router.post('/ai/scene-image', rateLimit, async (req, res) => {
  try {
    const body = z
      .object({
        prompt: z.string().min(5).max(4000),
        aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('9:16'),
        useFemalePresenter: z.boolean().default(true),
        characterConsistency: z.boolean().default(true),
        referenceImageBase64: z.string().max(15_000_000).optional(),
        referenceImageMimeType: z.string().max(60).optional(),
      })
      .parse(req.body);

    let presenter = getActivePresenter();
    if (body.referenceImageBase64) {
      presenter = setPresenterReferenceCache(
        body.referenceImageBase64,
        body.referenceImageMimeType || 'image/png'
      );
    } else if (body.useFemalePresenter && body.characterConsistency && !presenter.referenceImageBase64) {
      presenter = await generatePresenterReferenceImage();
    }

    const scenePrompt = buildCharacterConsistencyPrompt({
      scenePrompt: body.prompt,
      useFemalePresenter: body.useFemalePresenter,
      characterConsistency: body.characterConsistency,
      presenter,
    });

    const img = await generateSceneImage({
      scenePrompt,
      aspectRatio: body.aspectRatio === '9:16' ? '9:16' : '16:9',
      characterRefBase64:
        body.useFemalePresenter && body.characterConsistency
          ? presenter.referenceImageBase64
          : undefined,
      characterRefMimeType: presenter.referenceImageMimeType,
    });

    res.json({
      ok: true,
      data: {
        imageBase64: img.base64,
        mimeType: img.mimeType,
        presenter,
      },
    });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Generate an actual AI 3D animated scene clip (Veo 3.1 on Vertex AI or Gemini Omni 1.2 Flash)
router.post('/ai/video-clip', rateLimit, async (req, res) => {
  try {
    const body = z
      .object({
        prompt: z.string().min(10).max(4000),
        aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('9:16'),
        durationSec: z.number().min(4).max(8).optional(),
        quality: z.enum(['draft', 'standard', 'premium']).default('premium'),
        useFemalePresenter: z.boolean().default(true),
        characterConsistency: z.boolean().default(true),
        preferredEngine: z.enum(['auto', 'veo', 'omni']).default('auto'),
        referenceImageBase64: z.string().max(15_000_000).optional(),
        referenceImageMimeType: z.string().max(60).optional(),
        sceneImageBase64: z.string().max(15_000_000).optional(),
        sceneImageMimeType: z.string().max(60).optional(),
      })
      .parse(req.body);

    const clip = await generateAi3dVideoClip(body);
    res.json({ ok: true, data: { ...clip, videoBase64: await saveClip(clip.videoBase64) } });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Live SVG preview matching exact server-side FFmpeg renderer output
router.post('/render/preview-svg', (req, res) => {
  try {
    const body = z
      .object({
        scene: sceneSchema,
        aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
        visualStyle: z
          .enum([
            'Modern Technical Explainer',
            'Blueprint Architecture',
            'Code Walkthrough Focus',
            'High-Contrast Editorial',
          ])
          .default('Modern Technical Explainer'),
        progress: z.number().min(0).max(1).default(0.85),
        sceneNumber: z.number().min(1).default(1),
        totalScenes: z.number().min(1).default(1),
        projectTitle: z.string().max(180).default('CreatorForge AI'),
      })
      .parse(req.body);

    const dims =
      body.aspectRatio === '9:16'
        ? { width: 1080, height: 1920 }
        : body.aspectRatio === '1:1'
          ? { width: 1080, height: 1080 }
          : { width: 1920, height: 1080 };

    const svg = buildSceneSvg({
      scene: body.scene as StoryboardScene,
      width: dims.width,
      height: dims.height,
      visualStyle: body.visualStyle as VisualStyle,
      progress: body.progress,
      sceneNumber: body.sceneNumber,
      totalScenes: body.totalScenes,
      projectTitle: body.projectTitle,
    });

    res.type('image/svg+xml').send(svg);
  } catch (err) {
    handleApiError(res, err);
  }
});

// Export SRT or VTT directly without requiring a full video render
router.post('/subtitles/export', (req, res) => {
  try {
    const body = z
      .object({
        format: z.enum(['srt', 'vtt']),
        isVertical: z.boolean().default(false),
        scenes: z.array(sceneSchema).min(1),
      })
      .parse(req.body);
    const cues = buildSubtitleCues(body.scenes as StoryboardScene[], body.isVertical);
    const content = body.format === 'srt' ? generateSrt(cues) : generateVtt(cues);
    res.json({ ok: true, data: { content, cues } });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Enqueue async ephemeral H.264 MP4 render job
router.post('/render/jobs', rateLimit, async (req, res) => {
  try {
    const input = renderRequestSchema.parse(req.body);
    await validateClipsForScenes(input.scenes);
    const existingJobs = await listRenderJobsAsync();
    const activeForProject = existingJobs.find(
      (j) =>
        j.projectId === input.projectId &&
        ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(j.status)
    );
    if (activeForProject) {
      res.status(202).json({ ok: true, data: activeForProject });
      return;
    }
    const job = enqueueRenderJob({
      ...input,
      scenes: input.scenes as StoryboardScene[],
    });
    res.status(202).json({ ok: true, data: job });
  } catch (err) {
    handleApiError(res, err);
  }
});

// List render jobs
router.get('/render/jobs', async (_req, res) => {
  try {
    const jobs = await listRenderJobsAsync();
    res.json({ ok: true, data: jobs });
  } catch (err) {
    handleApiError(res, err);
  }
});

// Get single render job progress
router.get('/render/jobs/:jobId', async (req, res) => {
  try {
    const job = await getRenderJobAsync(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: 'Render job not found or expired.' });
      return;
    }
    res.json({ ok: true, data: job });
  } catch (err) {
    handleApiError(res, err);
  }
});

export async function streamSafeArtifact(
  req: express.Request,
  res: express.Response,
  filename: ArtifactFilename,
  contentType: string,
  downloadNameSuffix: string,
  store: RenderArtifactBackend = defaultRenderArtifactStore
) {
  const jobId = req.params.jobId;
  const isDownload = req.query.dl === '1';
  logRenderEvent('INFO', 'download.request', {
    jobId,
    filename,
    method: req.method,
    isDownload,
    range: req.headers.range || null,
  });

  const job = await getRenderJobAsync(jobId, store);
  if (!job) {
    logRenderEvent('WARNING', 'download.response', { jobId, filename, status: 404, reason: 'job_not_found' });
    res.status(404).json({ ok: false, error: 'Render job not found or expired.' });
    return;
  }
  if (job.status === 'expired' || (job.expiresAt && Date.now() > Date.parse(job.expiresAt))) {
    logRenderEvent('WARNING', 'download.response', { jobId, filename, status: 410, reason: 'expired' });
    res.status(410).json({ ok: false, error: 'Rendered file has expired and was removed.' });
    return;
  }
  if (job.status !== 'completed') {
    logRenderEvent('WARNING', 'download.response', { jobId, filename, status: 404, reason: `status_${job.status}` });
    res.status(404).json({ ok: false, error: `Rendered file is not ready (status: ${job.status}).` });
    return;
  }

  const meta = await store.statArtifact(jobId, filename);
  if (!meta) {
    logRenderEvent('ERROR', 'download.response', { jobId, filename, status: 404, reason: 'artifact_missing' });
    res.status(404).json({ ok: false, error: 'Temporary file no longer exists in storage.' });
    return;
  }

  const safeTitle =
    job.projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'creatorforge-video';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');

  if (isDownload) {
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.${downloadNameSuffix}"`);
    if (filename === 'output.mp4' && req.method !== 'HEAD') {
      await incrementDownloadCountAsync(jobId, store);
    }
  }

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(meta.sizeBytes));
    logRenderEvent('INFO', 'download.response', { jobId, filename, status: 200, head: true, sizeBytes: meta.sizeBytes });
    res.status(200).end();
    return;
  }

  // Support HTTP range requests for smooth video seeking in preview player
  const range = req.headers.range;
  if (range && !isDownload) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : meta.sizeBytes - 1;
    if (Number.isNaN(start) || start >= meta.sizeBytes || end >= meta.sizeBytes || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${meta.sizeBytes}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${meta.sizeBytes}`);
    res.setHeader('Content-Length', String(end - start + 1));
    const stream = await store.openArtifactStream(jobId, filename, { start, end });
    logRenderEvent('INFO', 'download.response', { jobId, filename, status: 206, start, end });
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(meta.sizeBytes));
  const stream = await store.openArtifactStream(jobId, filename);
  logRenderEvent('INFO', 'download.response', { jobId, filename, status: 200, sizeBytes: meta.sizeBytes });
  stream.pipe(res);
}

// Stream or download rendered MP4 (with voiceover + subtitles)
router.get('/render/jobs/:jobId/download', (req, res) => {
  void streamSafeArtifact(req, res, 'output.mp4', 'video/mp4', 'mp4').catch((err) => handleApiError(res, err));
});

// Download standalone mixed narration WAV
router.get('/render/jobs/:jobId/audio', (req, res) => {
  void streamSafeArtifact(req, res, 'narration.wav', 'audio/wav', 'wav').catch((err) => handleApiError(res, err));
});

// Download SRT / VTT subtitle file
router.get('/render/jobs/:jobId/subtitles/:format', (req, res) => {
  const fmt = req.params.format === 'vtt' ? 'vtt' : 'srt';
  void streamSafeArtifact(
    req,
    res,
    fmt === 'vtt' ? 'subtitles.vtt' : 'subtitles.srt',
    fmt === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8',
    fmt
  ).catch((err) => handleApiError(res, err));
});

// Manually delete ephemeral render file immediately after download
router.delete('/render/jobs/:jobId', async (req, res) => {
  try {
    await deleteRenderJobAsync(req.params.jobId);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    handleApiError(res, err);
  }
});

export default router;
