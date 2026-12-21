import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG } from '../config';
import type { NarrationVoice } from '../../src/types/studio';

// Dedicated module-scope audioAi client using v1beta for gemini-3.8-flash-lite-tts
let audioAiClient: GoogleGenAI | null = null;

function getAudioAiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'Text-to-Speech provider is not configured. Add GEMINI_API_KEY in Secrets or enable Google Cloud TTS on GCP.'
    );
  }
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return audioAiClient;
}

/**
 * Parses exact duration in seconds from a standard RIFF WAV buffer (24kHz mono 16-bit PCM).
 */
export function parseWavDurationSeconds(wavBuffer: Buffer): number {
  if (wavBuffer.length < 44) return 0;
  const riff = wavBuffer.toString('ascii', 0, 4);
  if (riff !== 'RIFF') return 0;
  const byteRate = wavBuffer.readUInt32LE(28);
  if (!byteRate || byteRate <= 0) return 0;

  // Locate the 'data' subchunk robustly (may not always sit at byte 36)
  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const safeSize = Math.min(chunkSize, wavBuffer.length - (offset + 8));
      return Number((safeSize / byteRate).toFixed(2));
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  return Number(((wavBuffer.length - 44) / byteRate).toFixed(2));
}

export interface SynthesizeSpeechResult {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  characterCount: number;
  provider: 'gemini-tts' | 'cloud-tts';
  voice: NarrationVoice;
}

export async function synthesizeNarration(params: {
  text: string;
  voice: NarrationVoice;
  style?: string;
  language?: string;
}): Promise<SynthesizeSpeechResult> {
  const cleanText = params.text.trim().slice(0, 3500);
  if (!cleanText) {
    throw new Error('Narration text cannot be empty.');
  }

  // Adapter hook for production Google Cloud Text-to-Speech via ADC
  if (SERVER_CONFIG.enableCloudTts && SERVER_CONFIG.gcpProjectId) {
    throw new Error(
      'Google Cloud Text-to-Speech adapter is enabled (ENABLE_CLOUD_TTS=true), please install @google-cloud/text-to-speech and grant roles/texttospeech.user on Cloud Run.'
    );
  }

  const audioAi = getAudioAiClient();
  const langCode = params.language?.toLowerCase().startsWith('en') || !params.language ? 'en-US' : 'en-US';

  const interaction = await audioAi.interactions.create({
    model: SERVER_CONFIG.ttsModel,
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: params.style || 'Clear, engaging technical educator voiceover',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: langCode,
          voice: params.voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('TTS returned no audio data. Please retry.');
  }

  const wavBuffer = Buffer.from(audio.data, 'base64');
  const durationSec = parseWavDurationSeconds(wavBuffer);

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    durationSec: durationSec > 0 ? durationSec : Math.max(2, Math.round(cleanText.split(/\s+/).length / 2.4)),
    characterCount: cleanText.length,
    provider: 'gemini-tts',
    voice: params.voice,
  };
}
