import os from 'os';
import path from 'path';
import type { AspectRatio } from '../src/types/studio';

export const SERVER_CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  useVertexAi: process.env.USE_VERTEX_AI === 'true' && Boolean(process.env.GOOGLE_CLOUD_PROJECT),
  gcpProjectId: process.env.GOOGLE_CLOUD_PROJECT || '',
  gcpRegion: process.env.GOOGLE_CLOUD_REGION || 'us-central1',
  enableCloudTts: process.env.ENABLE_CLOUD_TTS === 'true',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  ttsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
  hasGeminiApiKey: Boolean(process.env.GEMINI_API_KEY),
  tempRenderRoot: path.resolve(os.tmpdir(), 'creatorforge-renders'),
  defaultRenderTtlMs: Number(process.env.RENDER_TTL_MS || 30 * 60 * 1000), // 30 min ephemeral TTL
  maxConcurrentRenders: 2,
  rateLimitWindowMs: 60 * 1000,
  rateLimitMaxRequests: 60,
};

export const ASPECT_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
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
    ttsProvider: SERVER_CONFIG.enableCloudTts
      ? 'Google Cloud Text-to-Speech (ADC)'
      : SERVER_CONFIG.hasGeminiApiKey
        ? 'Gemini TTS (audio/wav)'
        : 'Not Configured',
    ttsModel: SERVER_CONFIG.ttsModel,
    storageMode: 'Ephemeral Download Only (Zero Permanent Storage)',
    ffmpegEnabled: true,
    gcpProjectId: SERVER_CONFIG.gcpProjectId || null,
    gcpRegion: SERVER_CONFIG.gcpRegion,
  };
}
