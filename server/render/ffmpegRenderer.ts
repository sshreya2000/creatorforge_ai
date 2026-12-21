import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';
import { ASPECT_DIMENSIONS } from '../config';
import { resolveSafeJobDir } from '../providers/storageProvider';
import { parseWavDurationSeconds } from '../providers/ttsProvider';
import { buildSceneSvg } from './svgSceneBuilder';
import { buildSubtitleCues, generateAss, generateSrt, generateVtt } from '../../src/lib/subtitles';
import type { AspectRatio, StoryboardScene, VisualStyle } from '../../src/types/studio';

function runCommand(cmd: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.slice(-600)}`));
    });
  });
}

export interface RenderPipelineInput {
  jobId: string;
  projectTitle: string;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  scenes: StoryboardScene[];
  includeSubtitles: boolean;
  includeMusicBed: boolean;
  subtitlePosition?: 'bottom' | 'center-lower';
  subtitleFontScale?: number;
  onProgress: (progress: number, stage: 'rendering_frames' | 'mixing_audio' | 'burning_subtitles', message: string) => void;
}

export interface RenderPipelineOutput {
  mp4Path: string;
  srtPath: string;
  vttPath: string;
  wavPath: string;
  outputSizeBytes: number;
  totalDurationSec: number;
  renderDurationSec: number;
  width: number;
  height: number;
}

/**
 * Real server-side video rendering pipeline:
 * 1. Rasterizes animated SVG frames via @resvg/resvg-js (with system Noto Sans / JetBrains Mono).
 * 2. Syncs each scene's real WAV voiceover (never clips audio; pads cleanly with silence if needed).
 * 3. Concatenates scenes into H.264 MP4 using FFmpeg libx264 + aac.
 * 4. Mixes optional copyright-safe synthesized ambient music bed underneath voiceover.
 * 5. Burns styled ASS subtitles with technical keyword highlighting (libass) and saves SRT/VTT/WAV exports.
 * 6. Removes temporary frame PNGs immediately to stay lightweight and ephemeral.
 */
export async function renderVideoWithFfmpeg(input: RenderPipelineInput): Promise<RenderPipelineOutput> {
  const startMs = Date.now();
  const dims = ASPECT_DIMENSIONS[input.aspectRatio];
  const { width, height } = dims;
  const isVertical = height > width;
  // Crisp 8 fps animation frames upscaled cleanly to 24 fps H.264 stream = fast Cloud Run / local render + smooth visuals
  const animFps = 8;
  const outputFps = 24;

  const jobDir = resolveSafeJobDir(input.jobId);
  const framesRoot = path.join(jobDir, 'frames');
  fs.mkdirSync(framesRoot, { recursive: true });

  const sceneClips: string[] = [];
  const sceneAudioPaths: string[] = [];
  const syncedScenes: StoryboardScene[] = [];

  const totalScenes = input.scenes.length;
  for (let i = 0; i < totalScenes; i++) {
    const scene = input.scenes[i];
    const sceneDir = path.join(framesRoot, `s${String(i + 1).padStart(2, '0')}`);
    fs.mkdirSync(sceneDir, { recursive: true });

    let durationSec = Math.max(3, scene.actualAudioDurationSec ?? scene.estimatedDurationSec);
    const rawWavPath = path.join(sceneDir, 'voice_raw.wav');
    const normWavPath = path.join(sceneDir, 'voice_norm.wav');

    if (scene.audioBase64) {
      const buf = Buffer.from(scene.audioBase64, 'base64');
      fs.writeFileSync(rawWavPath, buf);
      const parsedDur = parseWavDurationSeconds(buf);
      if (parsedDur > 0) {
        durationSec = Math.max(3, parsedDur + 0.35);
      }
      // Normalize audio to uniform 48kHz stereo PCM so concatenation never drifts or pops
      await runCommand('ffmpeg', [
        '-y',
        '-i', rawWavPath,
        '-af', `apad=whole_dur=${durationSec.toFixed(2)}`,
        '-ar', '48000',
        '-ac', '2',
        '-c:a', 'pcm_s16le',
        normWavPath,
      ]);
    } else {
      // Generate clean silent track if user hasn't generated voiceover for this scene yet
      await runCommand('ffmpeg', [
        '-y',
        '-f', 'lavfi',
        '-i', 'anullsrc=r=48000:cl=stereo',
        '-t', durationSec.toFixed(2),
        '-c:a', 'pcm_s16le',
        normWavPath,
      ]);
    }

    syncedScenes.push({ ...scene, actualAudioDurationSec: durationSec });
    sceneAudioPaths.push(normWavPath);

    // Cap per-scene unique animation frames for crisp, predictable render time
    const frameCount = Math.min(48, Math.max(12, Math.round(durationSec * animFps)));
    const stepFps = frameCount / durationSec;

    input.onProgress(
      Math.round(8 + (i / totalScenes) * 58),
      'rendering_frames',
      `Rendering animated scene ${i + 1} of ${totalScenes}: ${scene.title}`
    );

    for (let f = 0; f < frameCount; f++) {
      const progress = frameCount <= 1 ? 1 : f / (frameCount - 1);
      const svg = buildSceneSvg({
        scene,
        width,
        height,
        visualStyle: input.visualStyle,
        progress,
        sceneNumber: i + 1,
        totalScenes,
        projectTitle: input.projectTitle,
      });
      const resvg = new Resvg(svg, {
        font: {
          loadSystemFonts: true,
          defaultFontFamily: 'Noto Sans',
        },
        fitTo: { mode: 'width', value: width },
      });
      const pngData = resvg.render().asPng();
      fs.writeFileSync(path.join(sceneDir, `frame_${String(f).padStart(4, '0')}.png`), pngData);
    }

    const clipPath = path.join(jobDir, `clip_${String(i + 1).padStart(2, '0')}.mp4`);
    await runCommand('ffmpeg', [
      '-y',
      '-framerate', stepFps.toFixed(4),
      '-i', path.join(sceneDir, 'frame_%04d.png'),
      '-i', normWavPath,
      '-vf', `fps=${outputFps},format=yuv420p`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '22',
      '-c:a', 'aac',
      '-b:a', '160k',
      '-shortest',
      '-t', durationSec.toFixed(2),
      clipPath,
    ]);

    sceneClips.push(clipPath);
  }

  input.onProgress(70, 'mixing_audio', 'Combining scenes and synchronizing voiceover audio');

  // Concatenate clip videos
  const videoConcatList = path.join(jobDir, 'videos.txt');
  fs.writeFileSync(
    videoConcatList,
    sceneClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  // Concatenate normalized narration WAVs for standalone voiceover download
  const audioConcatList = path.join(jobDir, 'audios.txt');
  fs.writeFileSync(
    audioConcatList,
    sceneAudioPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  const wavPath = path.join(jobDir, 'narration.wav');
  await runCommand('ffmpeg', [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', audioConcatList,
    '-c:a', 'pcm_s16le',
    wavPath,
  ]);

  const mergedNoSubPath = path.join(jobDir, 'merged_raw.mp4');
  await runCommand('ffmpeg', [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', videoConcatList,
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '21',
    '-c:a', 'aac',
    '-b:a', '160k',
    mergedNoSubPath,
  ]);

  const totalDurationSec = Number(
    syncedScenes.reduce((acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec), 0).toFixed(2)
  );

  // Optional subtle copyright-safe ambient music bed synthesized directly inside FFmpeg
  const audioMixedPath = path.join(jobDir, 'merged_audio.mp4');
  if (input.includeMusicBed) {
    input.onProgress(82, 'mixing_audio', 'Mixing subtle ambient background bed with voiceover');
    await runCommand('ffmpeg', [
      '-y',
      '-i', mergedNoSubPath,
      '-f', 'lavfi',
      '-i', `aevalsrc=0.018*sin(2*PI*110*t)+0.014*sin(2*PI*164.81*t)+0.010*sin(2*PI*220*t)+0.008*sin(2*PI*261.63*t):s=48000:d=${totalDurationSec.toFixed(2)}`,
      '-filter_complex', '[1:a]lowpass=f=680,afade=t=in:st=0:d=1.5,afade=t=out:st=' + Math.max(0, totalDurationSec - 2).toFixed(2) + ':d=2[bed];[0:a][bed]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]',
      '-map', '0:v',
      '-map', '[aout]',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      audioMixedPath,
    ]);
  } else {
    fs.copyFileSync(mergedNoSubPath, audioMixedPath);
  }

  // Generate subtitles (SRT, VTT, and styled ASS)
  const cues = buildSubtitleCues(syncedScenes, isVertical);
  const srtPath = path.join(jobDir, 'subtitles.srt');
  const vttPath = path.join(jobDir, 'subtitles.vtt');
  const assPath = path.join(jobDir, 'subtitles.ass');
  fs.writeFileSync(srtPath, generateSrt(cues), 'utf8');
  fs.writeFileSync(vttPath, generateVtt(cues), 'utf8');
  fs.writeFileSync(
    assPath,
    generateAss(cues, width, height, input.subtitlePosition || 'bottom', input.subtitleFontScale || 1),
    'utf8'
  );

  const mp4Path = path.join(jobDir, 'output.mp4');
  if (input.includeSubtitles && cues.length > 0) {
    input.onProgress(91, 'burning_subtitles', 'Embedding keyword-highlighted subtitles into final MP4');
    // Execute inside jobDir with relative filename so libass never stumbles on path escaping
    await runCommand(
      'ffmpeg',
      [
        '-y',
        '-i', 'merged_audio.mp4',
        '-vf', 'ass=subtitles.ass',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '21',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        'output.mp4',
      ],
      jobDir
    );
  } else {
    await runCommand('ffmpeg', [
      '-y',
      '-i', audioMixedPath,
      '-c:v', 'copy',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      mp4Path,
    ]);
  }

  // Immediately delete heavy intermediate frame PNGs and partial clips to stay lean
  try {
    fs.rmSync(framesRoot, { recursive: true, force: true });
    for (const c of sceneClips) fs.rmSync(c, { force: true });
    fs.rmSync(mergedNoSubPath, { force: true });
    fs.rmSync(audioMixedPath, { force: true });
    fs.rmSync(videoConcatList, { force: true });
    fs.rmSync(audioConcatList, { force: true });
  } catch {
    // Non-fatal cleanup
  }

  const stat = fs.statSync(mp4Path);
  const renderDurationSec = Number(((Date.now() - startMs) / 1000).toFixed(1));

  return {
    mp4Path,
    srtPath,
    vttPath,
    wavPath,
    outputSizeBytes: stat.size,
    totalDurationSec,
    renderDurationSec,
    width,
    height,
  };
}
