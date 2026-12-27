import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG } from '../config';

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
        location: 'global',
      })
    : new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const parts: Array<
    | { inlineData: { data: string; mimeType: string } }
    | { text: string }
  > = [];

  if (params.characterRefBase64) {
    parts.push({
      inlineData: {
        data: params.characterRefBase64,
        mimeType: params.characterRefMimeType || 'image/png',
      },
    });
  }
  parts.push({
    text: [
      'Create the opening frame of ONE educational 3D cartoon scene.',
      params.characterRefBase64
        ? 'Keep the presenter identical to the reference (face, hair, clothes), but use the new pose, setting and composition described below.'
        : '',
      params.scenePrompt,
      'Show one main idea with large, simple objects a beginner can follow. Leave the top and bottom clear for captions. No text, letters or watermarks in the image.',
    ]
      .filter(Boolean)
      .join(' '),
  });

  const response = await ai.models.generateContent({
    model: SERVER_CONFIG.imageModel,
    contents: [{ role: 'user', parts }],
    config: {
      responseModalities: ['IMAGE'],
      imageConfig: {
        aspectRatio: params.aspectRatio,
      },
    },
  });

  const outParts = response.candidates?.[0]?.content?.parts || [];
  const imgPart = outParts.find((p) => p.inlineData?.data);
  if (!imgPart?.inlineData?.data) {
    throw new Error('Scene image generation returned no image.');
  }
  return {
    base64: imgPart.inlineData.data,
    mimeType: imgPart.inlineData.mimeType || 'image/png',
  };
}
