import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG } from '../config';
import type { PresenterProfile } from '../../src/types/studio';

/**
 * Permanent 3D Female Educational Presenter identity for CreatorForge AI.
 * Reused across all scenes and videos to maintain visual and vocal continuity.
 */
export const DEFAULT_FEMALE_PRESENTER: PresenterProfile = {
  id: 'maya-3d-v1',
  name: 'Maya',
  role: '3D Virtual Technical Educator',
  appearancePrompt:
    'Young South Asian-global woman in her late 20s rendered in high-end Pixar-meets-photorealistic cinematic 3D CGI style, warm intelligent smile, expressive dark brown eyes with natural catchlights, shoulder-length wavy dark espresso hair parted slightly off-center, consistent facial structure and natural skin subsurface scattering, realistic hand proportions and fluid natural gestures.',
  clothingPrompt:
    'Modern smart-casual tech educator outfit: tailored deep-navy structured blazer with subtle glowing cyan seam trim over a crisp slate-white crew-neck knit top, minimal silver geometric earrings, sleek dark trousers.',
  personalityPrompt:
    'Warm, encouraging, crystal-clear educator who makes complex software engineering concepts feel intuitive for a 6-year-old while staying completely accurate for senior engineers. Interacts physically with 3D props, glowing glass boxes, and floating holographic code.',
  voice: 'Kore',
};

// Module-level ephemeral cache of generated reference image
let cachedReference: { base64: string; mimeType: string; generatedAt: string } | null = null;

export function getActivePresenter(): PresenterProfile {
  if (cachedReference) {
    return {
      ...DEFAULT_FEMALE_PRESENTER,
      referenceImageBase64: cachedReference.base64,
      referenceImageMimeType: cachedReference.mimeType,
      generatedAt: cachedReference.generatedAt,
    };
  }
  return { ...DEFAULT_FEMALE_PRESENTER };
}

export function setPresenterReferenceCache(base64: string, mimeType: string): PresenterProfile {
  cachedReference = {
    base64,
    mimeType,
    generatedAt: new Date().toISOString(),
  };
  return getActivePresenter();
}

function getImageClient(): GoogleGenAI {
  if (SERVER_CONFIG.useVertexAi) {
    return new GoogleGenAI({
      vertexai: true,
      project: SERVER_CONFIG.gcpProjectId,
      location: 'global',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'Image generation requires either USE_VERTEX_AI=true with GOOGLE_CLOUD_PROJECT or GEMINI_API_KEY configured.'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function generatePresenterReferenceImage(params?: {
  forceRegenerate?: boolean;
  customAppearanceNote?: string;
}): Promise<PresenterProfile> {
  if (cachedReference && !params?.forceRegenerate) {
    return getActivePresenter();
  }

  const ai = getImageClient();
  const prompt = [
    'Master character turnaround / hero reference portrait for consistent 3D animation across multiple scenes.',
    DEFAULT_FEMALE_PRESENTER.appearancePrompt,
    DEFAULT_FEMALE_PRESENTER.clothingPrompt,
    params?.customAppearanceNote ? `Additional direction: ${params.customAppearanceNote}` : '',
    'Pose: friendly three-quarter view facing the camera, waist-up, one hand raised slightly as if introducing a floating glowing glass concept box.',
    'Environment: clean futuristic dark-indigo soft studio cyclorama with subtle volumetric rim lighting, soft global illumination, physically based materials, shallow depth of field, 8k CGI render look, zero text or watermarks.',
  ]
    .filter(Boolean)
    .join(' ');

  const response = await ai.models.generateContent({
    model: SERVER_CONFIG.imageModel,
    contents: prompt,
    config: {
      responseModalities: ['IMAGE'],
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find((p) => p.inlineData?.data);
  if (!imgPart?.inlineData?.data) {
    throw new Error(
      `Character reference generation with ${SERVER_CONFIG.imageModel} returned no image data. Check model availability and billing.`
    );
  }

  const mimeType = imgPart.inlineData.mimeType || 'image/png';
  return setPresenterReferenceCache(imgPart.inlineData.data, mimeType);
}

/**
 * Appends canonical character consistency & cinematic 3D rendering anchors to any scene prompt.
 */
export function buildCharacterConsistencyPrompt(params: {
  scenePrompt: string;
  useFemalePresenter: boolean;
  characterConsistency: boolean;
  presenter?: PresenterProfile;
}): string {
  const presenter = params.presenter || DEFAULT_FEMALE_PRESENTER;
  const parts: string[] = [];

  if (params.useFemalePresenter && params.characterConsistency) {
    parts.push(
      `[CHARACTER IDENTITY LOCK — MUST MATCH REFERENCE IMAGE EXACTLY] ${presenter.name}: ${presenter.appearancePrompt} Wearing: ${presenter.clothingPrompt}.`
    );
  } else if (params.useFemalePresenter) {
    parts.push(`Presenter: Friendly female 3D virtual educator (${presenter.appearancePrompt}).`);
  }

  parts.push(params.scenePrompt);
  parts.push(
    'Visual Quality: Premium cinematic 3D CGI animation, physically based rendering (PBR), global illumination, volumetric soft lighting, ambient occlusion, depth of field, fluid 24fps motion, crisp reflections, rich educational color grading, zero PowerPoint/slideshow look, zero distorted faces or garbled text.'
  );

  return parts.join('\n\n');
}
