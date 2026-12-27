import os from 'os';
import path from 'path';
import type { AspectRatio } from '../src/types/studio';

export const SERVER_CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  useVertexAi: process.env.USE_VERTEX_AI === 'true' && Boolean(process.env.GOOGLE_CLOUD_PROJECT),
  gcpProjectId: process.env.GOOGLE_CLOUD_PROJECT || '',
  gcpRegion: process.env.GOOGLE_CLOUD_REGION || 'asia-south1',
  enableCloudTts: process.env.ENABLE_CLOUD_TTS === 'true',
  // Text & reasoning model (Interactions API)
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  // QA inspection model (supports vision/video understanding)
  qaModel: process.env.GEMINI_QA_MODEL || 'gemini-3.8-flash',
  // High-quality TTS narration model (female voices)
  ttsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
  // Image generation model for permanent 3D female presenter reference
  imageModel: process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-2.1',
  // Primary AI 3D video models
  veoModelPremium: process.env.VEO_MODEL_PREMIUM || 'veo-3.1-generate-001',
  veoModelFast: process.env.VEO_MODEL_FAST || 'veo-3.1-fast-generate-001',
  omniVideoModel: process.env.OMNI_VIDEO_MODEL || 'gemini-omni-1.2-flash',
  hasGeminiApiKey: Boolean(process.env.GEMINI_API_KEY),
  tempRenderRoot: path.resolve(os.tmpdir(), 'creatorforge-renders'),
  defaultRenderTtlMs: Number(process.env.RENDER_TTL_MS || 30 * 60 * 1000), // 30 min completed render-job retention
  clipLocalDir: process.env.CLIP_LOCAL_DIR || path.resolve(os.tmpdir(), 'creatorforge-clips'),
  clipActiveRetentionMs: Number(process.env.CLIP_ACTIVE_RETENTION_MS || 24 * 60 * 60 * 1000), // 24h max active ceiling
  clipAbandonedTtlMs: Number(process.env.CLIP_ABANDONED_TTL_MS || 4 * 60 * 60 * 1000), // 4h unreferenced clip cleanup
  clipGcIntervalMs: Number(process.env.CLIP_GC_INTERVAL_MS || 5 * 60 * 1000), // 5m background GC interval
  clipStorageBucket: process.env.CLIP_STORAGE_BUCKET || process.env.VEO_STAGING_BUCKET_URI || '',
  maxConcurrentRenders: 1,
  rateLimitWindowMs: 60 * 1000,
  rateLimitMaxRequests: 60,
  // Optional GCS staging bucket for Veo long-running outputs if required by Vertex AI
  veoStagingBucketUri: process.env.VEO_STAGING_BUCKET_URI || '',
};

export function resolveVertexLocation(region: string): string {
  const normalized = region.trim().toLowerCase();
  if (normalized === 'global' || normalized === 'us' || normalized === 'eu') {
    return normalized;
  }
  if (normalized.startsWith('us-')) return 'us';
  if (normalized.startsWith('europe-')) return 'eu';
  return 'global';
}

// Fast 720p dimensions for rapid SVG-only previews
export const ASPECT_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 720, height: 720 },
};

// Full HD 1080p dimensions for premium AI 3D / hybrid video output
export const ASPECT_DIMENSIONS_HD: Record<AspectRatio, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
};

export function getProviderRuntimeInfo() {
  return {
    aiProvider: SERVER_CONFIG.useVertexAi
      ? 'Vertex AI (ADC)'
      : SERVER_CONFIG.hasGeminiApiKey
        ? 'Gemini API (Server Proxy)'
        : 'Not Configured',
    aiMode: SERVER_CONFIG.useVertexAi ? 'vertex-ai' : 'gemini-api',
    aiModel: SERVER_CONFIG.geminiModel,
    imageModel: SERVER_CONFIG.imageModel,
    veoModelPremium: SERVER_CONFIG.veoModelPremium,
    veoModelFast: SERVER_CONFIG.veoModelFast,
    omniVideoModel: SERVER_CONFIG.omniVideoModel,
    ttsProvider:
      SERVER_CONFIG.enableCloudTts || (SERVER_CONFIG.useVertexAi && !SERVER_CONFIG.hasGeminiApiKey)
        ? 'Google Cloud Text-to-Speech (ADC)'
        : SERVER_CONFIG.hasGeminiApiKey
          ? 'Gemini TTS (audio/wav)'
          : 'Not Configured',
    ttsModel: SERVER_CONFIG.ttsModel,
    storageMode: 'Ephemeral Download Only (Zero Permanent Storage)',
    ffmpegEnabled: true,
    gcpProjectId: SERVER_CONFIG.gcpProjectId || null,
    gcpRegion: SERVER_CONFIG.gcpRegion,
    vertexLocation: resolveVertexLocation(SERVER_CONFIG.gcpRegion),
  };
}
