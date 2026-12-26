import { spawn } from 'child_process';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { SERVER_CONFIG, resolveVertexLocation } from '../config';
import type { SceneQaReport } from '../../src/types/studio';

function runProcessCapture(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 16000) stdout = stdout.slice(-16000);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 16000) stderr = stderr.slice(-16000);
    });
    child.on('error', () => resolve({ stdout, stderr, code: -1 }));
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? -1 }));
  });
}

export interface TechnicalInspectionResult {
  hasVideo: boolean;
  hasAudio: boolean;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  blackFrameRatio?: number;
  issues: string[];
}

/**
 * Runs deterministic FFmpeg / ffprobe technical checks on a rendered MP4 file.
 */
export async function runTechnicalVideoChecks(mp4Path: string): Promise<TechnicalInspectionResult> {
  const issues: string[] = [];
  const probe = await runProcessCapture('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    mp4Path,
  ]);

  if (probe.code !== 0 || !probe.stdout.trim()) {
    return {
      hasVideo: false,
      hasAudio: false,
      durationSec: 0,
      issues: ['ffprobe could not inspect the rendered MP4 file. Verify ffmpeg/ffprobe are installed.'],
    };
  }

  let parsed: {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };
  try {
    parsed = JSON.parse(probe.stdout);
  } catch {
    return {
      hasVideo: false,
      hasAudio: false,
      durationSec: 0,
      issues: ['ffprobe returned invalid JSON metadata.'],
    };
  }

  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  const durationSec = Number(Number(parsed.format?.duration || 0).toFixed(2));

  let fps: number | undefined;
  if (videoStream?.r_frame_rate && videoStream.r_frame_rate.includes('/')) {
    const [num, den] = videoStream.r_frame_rate.split('/').map(Number);
    if (den > 0) fps = Number((num / den).toFixed(2));
  }

  if (!videoStream) issues.push('Missing video stream in MP4.');
  if (!audioStream) issues.push('Missing audio stream in MP4.');
  if (durationSec < 1) issues.push(`Rendered duration is too short (${durationSec}s).`);

  // Detect sustained black frames using ffmpeg blackdetect filter
  let blackFrameRatio = 0;
  if (videoStream && durationSec > 0) {
    const blackCheck = await runProcessCapture('ffmpeg', [
      '-i', mp4Path,
      '-vf', 'blackdetect=d=0.4:pix_th=0.10',
      '-an',
      '-f', 'null',
      '-',
    ]);
    const matches = blackCheck.stderr.match(/black_duration:([0-9.]+)/g) || [];
    const totalBlack = matches.reduce((sum, m) => sum + Number(m.replace('black_duration:', '')), 0);
    blackFrameRatio = Number(Math.min(1, totalBlack / durationSec).toFixed(3));
    if (blackFrameRatio > 0.15) {
      issues.push(`Detected ${(blackFrameRatio * 100).toFixed(1)}% black frames in output.`);
    }
  }

  return {
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
    durationSec,
    width: videoStream?.width,
    height: videoStream?.height,
    fps,
    blackFrameRatio,
    issues,
  };
}

const aiQaSchema = z.object({
  score: z.number().min(0).max(100),
  passed: z.boolean(),
  issues: z.array(z.string()),
  recommendations: z.array(z.string()),
});

function getQaAiClient(): GoogleGenAI | null {
  if (SERVER_CONFIG.useVertexAi && SERVER_CONFIG.gcpProjectId) {
    return new GoogleGenAI({
      vertexai: true,
      project: SERVER_CONFIG.gcpProjectId,
      location: resolveVertexLocation(SERVER_CONFIG.gcpRegion),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  if (process.env.GEMINI_API_KEY) {
    return new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return null;
}

/**
 * Mandatory Quality Inspection Agent:
 * Combines deterministic ffprobe/blackdetect technical checks with optional Gemini visual/pedagogical review.
 */
export async function inspectRenderedVideo(params: {
  mp4Path: string;
  title: string;
  topic: string;
  narrationSummary: string;
  expectedDurationSec: number;
}): Promise<SceneQaReport> {
  const tech = await runTechnicalVideoChecks(params.mp4Path);
  let score = 100;
  const issues = [...tech.issues];
  const recommendations: string[] = [];

  if (!tech.hasVideo) score -= 60;
  if (!tech.hasAudio) score -= 25;
  if ((tech.blackFrameRatio ?? 0) > 0.15) score -= 20;
  if (params.expectedDurationSec > 5 && tech.durationSec < params.expectedDurationSec * 0.5) {
    score -= 15;
    issues.push(
      `Duration mismatch: expected ~${params.expectedDurationSec}s but rendered ${tech.durationSec}s.`
    );
  }

  let checkedBy = 'ffprobe+blackdetect';

  // Run lightweight Gemini quality review on metadata & storytelling clarity
  const ai = getQaAiClient();
  if (ai) {
    try {
      const interaction = await ai.interactions.create({
        model: SERVER_CONFIG.qaModel,
        input: `Inspect this educational video render report and script summary:
Title: ${params.title}
Topic: ${params.topic}
Expected Duration: ${params.expectedDurationSec}s
Technical Checks: ${JSON.stringify(tech)}
Narration Summary: ${params.narrationSummary.slice(0, 2500)}

Evaluate educational clarity for BOTH a 6-year-old and a senior software engineer, visual storytelling strength, and technical integrity.
Return strict JSON: { "score": 0-100, "passed": boolean, "issues": string[], "recommendations": string[] }.`,
        system_instruction:
          'You are a strict Video Quality Assurance Director. Never give 100 unless technical checks have zero issues and the explanation is crystal clear visually and technically.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              score: { type: 'number' },
              passed: { type: 'boolean' },
              issues: { type: 'array', items: { type: 'string' } },
              recommendations: { type: 'array', items: { type: 'string' } },
            },
            required: ['score', 'passed', 'issues', 'recommendations'],
          },
        },
      });
      const text = interaction.output_text?.trim();
      if (text) {
        const parsed = aiQaSchema.parse(JSON.parse(text));
        score = Math.round((score + parsed.score) / 2);
        issues.push(...parsed.issues);
        recommendations.push(...parsed.recommendations);
        checkedBy = `ffprobe+blackdetect+${SERVER_CONFIG.qaModel}`;
      }
    } catch {
      // Fall back cleanly to deterministic technical QA report
    }
  }

  const finalScore = Math.max(0, Math.min(100, score));
  return {
    score: finalScore,
    passed: finalScore >= 70 && tech.hasVideo,
    issues: Array.from(new Set(issues)),
    recommendations: Array.from(new Set(recommendations)),
    checkedBy,
    checkedAt: new Date().toISOString(),
    technicalChecks: {
      hasVideo: tech.hasVideo,
      hasAudio: tech.hasAudio,
      durationSec: tech.durationSec,
      width: tech.width,
      height: tech.height,
      fps: tech.fps,
      blackFrameRatio: tech.blackFrameRatio,
    },
  };
}
