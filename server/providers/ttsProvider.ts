import { GoogleGenAI } from '@google/genai';
import textToSpeech from '@google-cloud/text-to-speech';
import { SERVER_CONFIG } from '../config';
import type { NarrationVoice } from '../../src/types/studio';

// Dedicated module-scope audioAi client using v1beta for gemini-3.8-flash-lite-tts
let audioAiClient: GoogleGenAI | null = null;
let cloudTtsClient: InstanceType<typeof textToSpeech.TextToSpeechClient> | null = null;

function getCloudTtsClient() {
  if (!cloudTtsClient) {
    cloudTtsClient = new textToSpeech.TextToSpeechClient();
  }
  return cloudTtsClient;
}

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

async function synthesizeWithCloudTts(params: {
  text: string;
  voice: NarrationVoice;
  languageCode: string;
}): Promise<SynthesizeSpeechResult> {
  const client = getCloudTtsClient();
  const primaryVoice = `${params.languageCode}-Chirp3-HD-${params.voice}`;
  const fallbackVoice = `${params.languageCode}-Neural2-F`;

  const callTts = async (voiceName: string) => {
    const [response] = await client.synthesizeSpeech({
      input: { text: params.text },
      voice: { languageCode: params.languageCode, name: voiceName, ssmlGender: 'FEMALE' },
      audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000 },
    });
    return response;
  };

  let response;
  try {
    response = await callTts(primaryVoice);
  } catch {
    response = await callTts(fallbackVoice);
  }

  if (!response.audioContent) {
    throw new Error('Google Cloud Text-to-Speech returned no audio content.');
  }

  const wavBuffer = Buffer.isBuffer(response.audioContent)
    ? response.audioContent
    : typeof response.audioContent === 'string'
      ? Buffer.from(response.audioContent, 'base64')
      : Buffer.from(response.audioContent);

  const audioBase64 = wavBuffer.toString('base64');
  const durationSec = parseWavDurationSeconds(wavBuffer);

  return {
    audioBase64,
    mimeType: 'audio/wav',
    durationSec:
      durationSec > 0 ? durationSec : Math.max(2, Math.round(params.text.split(/\s+/).length / 2.4)),
    characterCount: params.text.length,
    provider: 'cloud-tts',
    voice: params.voice,
  };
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

  const langCode = params.language?.toLowerCase().startsWith('en') || !params.language ? 'en-US' : 'en-US';

  // Use Google Cloud Text-to-Speech via ADC when enabled or on Vertex AI without a Gemini API key
  if (SERVER_CONFIG.enableCloudTts || (SERVER_CONFIG.useVertexAi && !process.env.GEMINI_API_KEY)) {
    return synthesizeWithCloudTts({
      text: cleanText,
      voice: params.voice,
      languageCode: langCode,
    });
  }

  const audioAi = getAudioAiClient();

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
