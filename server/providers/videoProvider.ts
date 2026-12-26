import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG, resolveVertexLocation } from '../config';
import {
  buildCharacterConsistencyPrompt,
  generatePresenterReferenceImage,
  getActivePresenter,
  setPresenterReferenceCache,
} from './presenter';
import { generateSceneImage } from './sceneImage';
import type { AspectRatio, GenerationQuality, PresenterProfile } from '../../src/types/studio';

export interface GenerateVideoClipInput {
  prompt: string;
  aspectRatio: AspectRatio;
  durationSec?: number;
  quality?: GenerationQuality;
  useFemalePresenter?: boolean;
  characterConsistency?: boolean;
  presenter?: PresenterProfile;
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
  sceneImageBase64?: string;
  sceneImageMimeType?: string;
  preferredEngine?: 'auto' | 'veo' | 'omni';
}

export interface GenerateVideoClipResult {
  videoBase64: string;
  mimeType: string;
  modelUsed: string;
  providerUsed: 'veo-vertex-ai' | 'gemini-omni';
  durationSec: number;
  promptUsed: string;
}

function getGeminiVideoClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'Gemini Omni video generation requires GEMINI_API_KEY with video generation enabled (paid tier).'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getVertexVideoClient(): GoogleGenAI {
  if (!SERVER_CONFIG.useVertexAi || !SERVER_CONFIG.gcpProjectId) {
    throw new Error(
      'Vertex AI Veo requires USE_VERTEX_AI=true and GOOGLE_CLOUD_PROJECT configured on Cloud Run with Application Default Credentials.'
    );
  }
  return new GoogleGenAI({
    vertexai: true,
    project: SERVER_CONFIG.gcpProjectId,
    location: resolveVertexLocation(SERVER_CONFIG.gcpRegion),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function pickVeoModel(quality: GenerationQuality): string {
  return quality === 'premium' ? SERVER_CONFIG.veoModelPremium : SERVER_CONFIG.veoModelFast;
}

async function generateWithOmni(
  promptUsed: string,
  input: GenerateVideoClipInput
): Promise<GenerateVideoClipResult> {
  const ai = getGeminiVideoClient();
  const contentParts: Array<Record<string, unknown>> = [];

  const refImageB64 =
    input.referenceImageBase64 ||
    (input.useFemalePresenter && input.characterConsistency
      ? (input.presenter || getActivePresenter()).referenceImageBase64
      : undefined);
  const refImageMime =
    input.referenceImageMimeType ||
    (input.presenter || getActivePresenter()).referenceImageMimeType ||
    'image/png';

  if (refImageB64) {
    contentParts.push({
      type: 'image',
      data: refImageB64,
      mime_type: refImageMime,
    });
  }

  contentParts.push({
    type: 'text',
    text: `${promptUsed}\nAspect ratio: ${input.aspectRatio}. Keep subject framing safe for mobile and subtitle overlays at the bottom.`,
  });

  const interaction = await ai.interactions.create({
    model: SERVER_CONFIG.omniVideoModel,
    input: contentParts as never,
    store: false,
  });

  const video = interaction.output_video;
  if (!video?.data) {
    throw new Error(
      `Model ${SERVER_CONFIG.omniVideoModel} returned no video data. Check API access, billing tier, and prompt safety filters.`
    );
  }

  return {
    videoBase64: video.data,
    mimeType: video.mime_type || 'video/mp4',
    modelUsed: SERVER_CONFIG.omniVideoModel,
    providerUsed: 'gemini-omni',
    durationSec: Math.max(4, Math.min(8, input.durationSec ?? 6)),
    promptUsed,
  };
}

async function generateWithVeo(
  promptUsed: string,
  input: GenerateVideoClipInput
): Promise<GenerateVideoClipResult> {
  const ai = getVertexVideoClient();
  const model = pickVeoModel(input.quality ?? 'premium');

  let refImageB64 =
    input.referenceImageBase64 ||
    (input.useFemalePresenter && input.characterConsistency
      ? (input.presenter || getActivePresenter()).referenceImageBase64
      : undefined);
  let refImageMime =
    input.referenceImageMimeType ||
    (input.presenter || getActivePresenter()).referenceImageMimeType ||
    'image/png';

  if (input.referenceImageBase64) {
    setPresenterReferenceCache(input.referenceImageBase64, refImageMime);
  } else if (!refImageB64 && (input.useFemalePresenter ?? true) && (input.characterConsistency ?? true)) {
    const generated = await generatePresenterReferenceImage();
    refImageB64 = generated.referenceImageBase64;
    refImageMime = generated.referenceImageMimeType || 'image/png';
  }

  // Use approved scene image if provided; otherwise generate a fresh image for this scene
  const sceneImage = input.sceneImageBase64
    ? {
        base64: input.sceneImageBase64,
        mimeType: input.sceneImageMimeType || 'image/png',
      }
    : await generateSceneImage({
        scenePrompt: promptUsed,
        aspectRatio: input.aspectRatio === '9:16' ? '9:16' : '16:9',
        characterRefBase64: refImageB64,
        characterRefMimeType: refImageMime,
      });
  // Veo 3.1 accepts 4, 6 or 8 seconds
  const wanted = input.durationSec ?? 6;
  const veoDuration = wanted <= 4 ? 4 : wanted <= 6 ? 6 : 8;

  // Build request compatible with @google/genai generateVideos on Vertex AI
  const request: Record<string, unknown> = {
    model,
    prompt: promptUsed,
    config: {
      aspectRatio: input.aspectRatio === '1:1' ? '16:9' : input.aspectRatio,
      numberOfVideos: 1,
      durationSeconds: veoDuration,
      generateAudio: false, // narration is added by our own TTS
      ...(SERVER_CONFIG.veoStagingBucketUri
        ? { outputGcsUri: SERVER_CONFIG.veoStagingBucketUri }
        : {}),
    },
  };

  request.image = { imageBytes: sceneImage.base64, mimeType: sceneImage.mimeType };

  // Call generateVideos using SDK; handle long-running operation polling
  const modelsApi = ai.models as unknown as {
    generateVideos?: (req: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
  if (typeof modelsApi.generateVideos !== 'function') {
    throw new Error(
      `Installed @google/genai SDK does not expose models.generateVideos for ${model}.`
    );
  }

  let operation = await modelsApi.generateVideos(request);
  const maxPollAttempts = 30;
  for (let attempt = 0; attempt < maxPollAttempts && !operation.done; attempt++) {
    await new Promise((r) => setTimeout(r, 8000));
    const opsApi = ai.operations as unknown as {
      getVideosOperation?: (params: { operation: Record<string, unknown> }) => Promise<Record<string, unknown>>;
    };
    if (typeof opsApi.getVideosOperation !== 'function') break;
    operation = await opsApi.getVideosOperation({ operation });
  }

  if (!operation.done) {
    throw new Error(`Veo generation timed out while polling ${model}.`);
  }

  const response = operation.response as
    | { generatedVideos?: Array<{ video?: { videoBytes?: string; mimeType?: string; uri?: string } }> }
    | undefined;
  const firstVideo = response?.generatedVideos?.[0]?.video;
  if (!firstVideo?.videoBytes) {
    if (firstVideo?.uri) {
      throw new Error(
        `Veo returned a GCS URI (${firstVideo.uri}) instead of inline bytes. Ensure staging download with roles/storage.objectAdmin is configured.`
      );
    }
    throw new Error(
      `Veo (${model}) finished without returning video bytes. Check Vertex AI quota, billing, and region support.`
    );
  }

  return {
    videoBase64: firstVideo.videoBytes,
    mimeType: firstVideo.mimeType || 'video/mp4',
    modelUsed: model,
    providerUsed: 'veo-vertex-ai',
    durationSec: veoDuration,
    promptUsed,
  };
}

/**
 * Generates an actual AI 3D animated scene video clip.
 * Never returns fake/mock videos; throws clear actionable errors if cloud video APIs are unavailable.
 */
export async function generateAi3dVideoClip(
  input: GenerateVideoClipInput
): Promise<GenerateVideoClipResult> {
  const promptUsed = buildCharacterConsistencyPrompt({
    scenePrompt: input.prompt,
    useFemalePresenter: input.useFemalePresenter ?? true,
    characterConsistency: input.characterConsistency ?? true,
    presenter: input.presenter,
  });

  const preferred = input.preferredEngine || 'auto';
  const errors: string[] = [];

  if (preferred === 'veo' || (preferred === 'auto' && SERVER_CONFIG.useVertexAi)) {
    try {
      return await generateWithVeo(promptUsed, input);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Veo: ${msg}`);
      if (preferred === 'veo') throw new Error(errors.join(' | '));
    }
  }

  if (preferred === 'omni' || (preferred === 'auto' && process.env.GEMINI_API_KEY)) {
    try {
      return await generateWithOmni(promptUsed, input);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Gemini Omni: ${msg}`);
      if (preferred === 'omni') throw new Error(errors.join(' | '));
    }
  }

  throw new Error(
    `AI 3D video generation unavailable. ${
      errors.length > 0
        ? errors.join(' | ')
        : 'Configure Vertex AI Veo (USE_VERTEX_AI=true, GOOGLE_CLOUD_PROJECT, roles/aiplatform.user + billing) or paid GEMINI_API_KEY for gemini-omni-1.2-flash.'
    }`
  );
}
