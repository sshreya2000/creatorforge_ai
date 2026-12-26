import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG, resolveVertexLocation } from '../config';

/** One still image per scene. It becomes the first frame of that scene's video clip. */
export async function generateSceneImage(params: {
  scenePrompt: string;
  aspectRatio: '16:9' | '9:16';
  characterRefBase64?: string;
  characterRefMimeType?: string;
}): Promise<{ base64: string; mimeType: string }> {
  const ai = SERVER_CONFIG.useVertexAi
    ? new GoogleGenAI({
        vertexai: true,
        project: SERVER_CONFIG.gcpProjectId,
        location: resolveVertexLocation(SERVER_CONFIG.gcpRegion),
      })
    : new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const input: Array<Record<string, unknown>> = [];
  if (params.characterRefBase64) {
    input.push({
      type: 'image',
      data: params.characterRefBase64,
      mime_type: params.characterRefMimeType || 'image/png',
    });
  }
  input.push({
    type: 'text',
    text: [
      'Create the opening frame of ONE educational 3D cartoon scene.',
      params.characterRefBase64
        ? 'Keep the presenter identical to the reference (face, hair, clothes), but use the new pose, setting and composition described below.'
        : '',
      params.scenePrompt,
      'Show one main idea with large, simple objects a beginner can follow. Leave the top and bottom clear for captions. No text, letters or watermarks in the image.',
    ].join(' '),
  });

  const interaction = await ai.interactions.create({
    model: SERVER_CONFIG.imageModel,
    input: input as never,
    store: false,
    response_format: { type: 'image', aspect_ratio: params.aspectRatio },
  });

  const img = interaction.output_image;
  if (!img?.data) throw new Error('Scene image generation returned no image.');
  return { base64: img.data, mimeType: img.mime_type || 'image/png' };
}
