import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';
import { ASPECT_DIMENSIONS, ASPECT_DIMENSIONS_HD } from '../config';
import { resolveSafeJobDir } from '../providers/storageProvider';
import { parseWavDurationSeconds } from '../providers/ttsProvider';
import { inspectRenderedVideo } from '../providers/qaAgent';
import { buildSceneSvg } from './svgSceneBuilder';
import { writeLabelPngs } from './labelOverlay';
import { loadClip, validateClipsForScenes } from '../providers/clipStore';
import { buildSubtitleCues, generateAss, generateSrt, generateVtt } from '../../src/lib/subtitles';
import type {
  AspectRatio,
  RenderEngine,
  SceneQaReport,
  StoryboardScene,
  VisualStyle,
} from '../../src/types/studio';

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
  topic?: string;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  scenes: StoryboardScene[];
  includeSubtitles: boolean;
  includeMusicBed: boolean;
  includeSfx?: boolean;
  cinematicTransitions?: boolean;
  renderEngine?: RenderEngine;
  qaEnabled?: boolean;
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
  fps: number;
  qaSummary?: SceneQaReport;
}

function mapXfadeTransition(t?: string): string {
  switch (t) {
    case 'slideleft':
    case 'smoothleft':
      return 'smoothleft';
    case 'slideright':
      return 'smoothright';
    case 'fade':
      return 'fade';
    default:
      return 'dissolve';
  }
}

export type FfmpegRunner = (cmd: string, args: string[], cwd?: string) => Promise<void>;

export interface MergeNode {
  clipPath: string;
  durationSec: number;
  lastSceneIndex: number;
  isIntermediate?: boolean;
}

/**
 * Pairwise binary-tree xfade merger.
 * Opens only 2 video streams per FFmpeg process (O(1) decoder memory instead of O(N)),
 * preserves exact scene order, transition types, transition offsets, and non-overlapping audio.
 */
export async function mergeClipsPairwise(params: {
  nodes: MergeNode[];
  transitions: Array<string | undefined>;
  transitionDur: number;
  jobDir: string;
  outputPath: string;
  preset: string;
  crf: string;
  threads?: number;
  runner?: FfmpegRunner;
}): Promise<number> {
  const {
    transitions,
    transitionDur,
    jobDir,
    outputPath,
    preset,
    crf,
    threads = 2,
    runner = runCommand,
  } = params;

  let current = [...params.nodes];
  if (current.length === 0) {
    throw new Error('Cannot merge zero scene clips.');
  }
  if (current.length === 1) {
    if (path.resolve(current[0].clipPath) !== path.resolve(outputPath)) {
      fs.copyFileSync(current[0].clipPath, outputPath);
    }
    return current[0].durationSec;
  }

  const intermediateFiles: string[] = [];
  let round = 0;

  try {
    while (current.length > 1) {
      round++;
      const next: MergeNode[] = [];

      for (let i = 0; i < current.length; i += 2) {
        if (i + 1 >= current.length) {
          next.push(current[i]);
          continue;
        }

        const left = current[i];
        const right = current[i + 1];
        const isFinalMerge = current.length === 2 && i === 0;
        const pairOut = isFinalMerge
          ? outputPath
          : path.join(jobDir, `merge_r${round}_${i / 2}.mp4`);

        if (!isFinalMerge) {
          intermediateFiles.push(pairOut);
        }

        const xfadeType = mapXfadeTransition(transitions[left.lastSceneIndex]);
        const safeOffset = Math.max(0.2, left.durationSec - transitionDur);
        const trimDur = Math.max(0.2, left.durationSec - transitionDur);
        const filterComplex = [
          `[0:v][1:v]xfade=transition=${xfadeType}:duration=${transitionDur}:offset=${safeOffset.toFixed(3)}[vout]`,
          `[0:a]atrim=0:${trimDur.toFixed(3)},asetpts=PTS-STARTPTS[a0]`,
          `[1:a]asetpts=PTS-STARTPTS[a1]`,
          `[a0][a1]concat=n=2:v=0:a=1[aout]`,
        ].join(';');

        await runner('ffmpeg', [
          '-y',
          '-threads', String(threads),
          '-i', left.clipPath,
          '-i', right.clipPath,
          '-filter_complex', filterComplex,
          '-map', '[vout]',
          '-map', '[aout]',
          '-c:v', 'libx264',
          '-preset', preset,
          '-crf', crf,
          '-threads', String(threads),
          '-c:a', 'aac',
          '-b:a', '192k',
          pairOut,
        ]);

        // Delete consumed intermediate files immediately to keep /tmp (RAM) low
        if (left.isIntermediate) fs.rmSync(left.clipPath, { force: true });
        if (right.isIntermediate) fs.rmSync(right.clipPath, { force: true });

        next.push({
          clipPath: pairOut,
          durationSec: trimDur + right.durationSec,
          lastSceneIndex: right.lastSceneIndex,
          isIntermediate: !isFinalMerge,
        });
      }

      current = next;
    }

    return current[0].durationSec;
  } catch (err) {
    for (const f of intermediateFiles) {
      fs.rmSync(f, { force: true });
    }
    throw err;
  }
}

/**
 * Production post-production pipeline:
 * 1. For scenes with an AI-generated 3D MP4 clip (Veo 3.1 / Gemini Omni), scales & trims cleanly to narration duration.
 * 2. For scenes without a 3D clip (code overlays or fast preview), rasterizes high-res SVG motion frames via @resvg/resvg-js.
 * 3. Synchronizes normalized 48kHz stereo WAV narration (never clips voiceover).
 * 4. Joins scenes using cinematic xfade transitions (or fast concat in svg-fast mode).
 * 5. Mixes optional ambient music bed + subtle transition chimes and normalizes loudness (loudnorm).
 * 6. Burns keyword-highlighted ASS subtitles + exports SRT/VTT/WAV.
 * 7. Runs mandatory technical + Gemini QA inspection via ffprobe & blackdetect.
 */
export async function renderVideoWithFfmpeg(input: RenderPipelineInput): Promise<RenderPipelineOutput> {
  const startMs = Date.now();
  await validateClipsForScenes(input.scenes);
  const engine: RenderEngine = input.renderEngine || 'hybrid-3d-svg';
  const hasAnyAiClip = input.scenes.some((s) => Boolean(s.generatedClipBase64));
  const useHd = engine !== 'svg-fast' || hasAnyAiClip;
  const dims = useHd ? ASPECT_DIMENSIONS_HD[input.aspectRatio] : ASPECT_DIMENSIONS[input.aspectRatio];
  const { width, height } = dims;
  const isVertical = height > width;
  const outputFps = useHd ? 30 : 24;
  const animFps = engine === 'svg-fast' ? 2 : 10;
  const maxFramesPerScene = engine === 'svg-fast' ? 16 : 100;
  const useXfade = (input.cinematicTransitions ?? true) && input.scenes.length > 1 && engine !== 'svg-fast';
  const preset = engine === 'svg-fast' ? 'ultrafast' : 'veryfast';
  const crf = engine === 'svg-fast' ? '24' : '20';

  const transitionDur = 0.5;
  const jobDir = resolveSafeJobDir(input.jobId);
  const framesRoot = path.join(jobDir, 'frames');
  fs.mkdirSync(framesRoot, { recursive: true });

  const sceneClips: string[] = [];
  const sceneDurations: number[] = [];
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
        // Silent tail so the transition never covers speech
        durationSec = Math.max(3, parsedDur + 0.3 + (useXfade ? transitionDur : 0));
      }
      await runCommand('ffmpeg', [
        '-y',
        '-i', rawWavPath,
        '-af', `apad=whole_dur=${durationSec.toFixed(2)},loudnorm=I=-16:TP=-1.5:LRA=11`,
        '-ar', '48000',
        '-ac', '2',
        '-c:a', 'pcm_s16le',
        normWavPath,
      ]);
    } else {
      await runCommand('ffmpeg', [
        '-y',
        '-f', 'lavfi',
        '-i', 'anullsrc=r=48000:cl=stereo',
        '-t', durationSec.toFixed(2),
        '-c:a', 'pcm_s16le',
        normWavPath,
      ]);
    }

    // Time this scene occupies in the final video (the overlap belongs to the next scene)
    const shownSec = useXfade && i < totalScenes - 1 ? durationSec - transitionDur : durationSec;
    syncedScenes.push({ ...scene, actualAudioDurationSec: shownSec });
    sceneAudioPaths.push(normWavPath);
    sceneDurations.push(durationSec);

    const clipPath = path.join(jobDir, `clip_${String(i + 1).padStart(2, '0')}.mp4`);

    if (scene.generatedClipBase64) {
      input.onProgress(
        Math.round(8 + (i / totalScenes) * 58),
        'rendering_frames',
        `Composing 3D AI scene ${i + 1} of ${totalScenes}: ${scene.title}`
      );
      const rawClipPath = path.join(sceneDir, 'ai_raw.mp4');
      fs.writeFileSync(rawClipPath, await loadClip(scene.generatedClipBase64));
      // If narration is longer than the clip, hold the last frame instead of replaying it
      const labels = writeLabelPngs(sceneDir, scene.onScreenText || [], width, height);
      let graph = `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${outputFps},tpad=stop_mode=clone:stop_duration=${durationSec.toFixed(2)}[v0]`;
      labels.forEach((_, n) => {
        const start = (0.4 + (n * durationSec * 0.6) / labels.length).toFixed(2);
        graph += `;[${n + 2}:v]format=rgba,fade=t=in:st=${start}:d=0.4:alpha=1[l${n}];[v${n}][l${n}]overlay=0:0[v${n + 1}]`;
      });
      graph += `;[v${labels.length}]format=yuv420p[v]`;
      await runCommand('ffmpeg', [
        '-y',
        '-threads', '2',
        '-i', rawClipPath,
        '-i', normWavPath,
        ...labels.flatMap((p) => ['-loop', '1', '-framerate', String(outputFps), '-t', durationSec.toFixed(2), '-i', p]),
        '-filter_complex', graph,
        '-map', '[v]',
        '-map', '1:a:0',
        '-c:v', 'libx264',
        '-preset', preset,
        '-crf', crf,
        '-threads', '2',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-t', durationSec.toFixed(2),
        clipPath,
      ]);
    } else {
      const frameCount = Math.min(maxFramesPerScene, Math.max(6, Math.round(durationSec * animFps)));
      const stepFps = frameCount / durationSec;

      input.onProgress(
        Math.round(8 + (i / totalScenes) * 58),
        'rendering_frames',
        `Rendering visual scene ${i + 1} of ${totalScenes}: ${scene.title}`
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

      await runCommand('ffmpeg', [
        '-y',
        '-threads', '2',
        '-framerate', stepFps.toFixed(4),
        '-i', path.join(sceneDir, 'frame_%04d.png'),
        '-i', normWavPath,
        '-vf', `fps=${outputFps},format=yuv420p`,
        '-c:v', 'libx264',
        '-preset', preset,
        '-crf', crf,
        '-threads', '2',
        '-c:a', 'aac',
        '-b:a', '160k',
        '-shortest',
        '-t', durationSec.toFixed(2),
        clipPath,
      ]);
    }

    sceneClips.push(clipPath);

    // Free in-memory /tmp PNG frames and raw media immediately after encoding this scene
    try {
      for (const entry of fs.readdirSync(sceneDir)) {
        if (entry === 'voice_norm.wav') continue;
        fs.rmSync(path.join(sceneDir, entry), { force: true });
      }
    } catch {
      // Non-fatal per-scene cleanup
    }
  }

  input.onProgress(70, 'mixing_audio', 'Combining scenes with smooth fade transitions and voiceover');

  const mergedNoSubPath = path.join(jobDir, 'merged_raw.mp4');
  const wavPath = path.join(jobDir, 'narration.wav');
  const audioConcatList = path.join(jobDir, 'audios.txt');
  let usedXfade = false;

  if (useXfade && sceneClips.length > 1) {
    try {
      await mergeClipsPairwise({
        nodes: sceneClips.map((clipPath, idx) => ({
          clipPath,
          durationSec: sceneDurations[idx],
          lastSceneIndex: idx,
        })),
        transitions: input.scenes.map((s) => s.transition),
        transitionDur,
        jobDir,
        outputPath: mergedNoSubPath,
        preset,
        crf,
        threads: 2,
      });
      usedXfade = true;
    } catch {
      // Safe fallback to direct stream-copy concat if xfade fails on mismatched streams
      const videoConcatList = path.join(jobDir, 'videos.txt');
      fs.writeFileSync(
        videoConcatList,
        sceneClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
      );
      await runCommand('ffmpeg', [
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', videoConcatList,
        '-c', 'copy',
        mergedNoSubPath,
      ]);
    }
  } else {
    const videoConcatList = path.join(jobDir, 'videos.txt');
    fs.writeFileSync(
      videoConcatList,
      sceneClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
    );
    await runCommand('ffmpeg', [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', videoConcatList,
      '-c', 'copy',
      mergedNoSubPath,
    ]);
  }

  // Export standalone narration WAV matching the exact final timeline
  if (usedXfade) {
    await runCommand('ffmpeg', [
      '-y',
      '-i', mergedNoSubPath,
      '-vn',
      '-ar', '48000',
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      wavPath,
    ]);
  } else {
    fs.writeFileSync(
      audioConcatList,
      sceneAudioPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
    );
    await runCommand('ffmpeg', [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', audioConcatList,
      '-c:a', 'pcm_s16le',
      wavPath,
    ]);
  }

  // Free scene clips and frame dirs right after merging to keep /tmp (RAM) low
  try {
    fs.rmSync(framesRoot, { recursive: true, force: true });
    for (const c of sceneClips) fs.rmSync(c, { force: true });
  } catch {
    // Non-fatal cleanup
  }

  const totalDurationSec = Number(
    syncedScenes.reduce((acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec), 0).toFixed(2)
  );

  // Mix optional copyright-safe ambient music bed underneath voiceover
  const audioMixedPath = path.join(jobDir, 'merged_audio.mp4');
  if (input.includeMusicBed) {
    input.onProgress(82, 'mixing_audio', 'Mixing subtle ambient background bed with normalized voiceover');
    await runCommand('ffmpeg', [
      '-y',
      '-i', mergedNoSubPath,
      '-f', 'lavfi',
      '-i', `aevalsrc=0.015*sin(2*PI*110*t)+0.012*sin(2*PI*164.81*t)+0.008*sin(2*PI*220*t)+0.006*sin(2*PI*261.63*t):s=48000:d=${totalDurationSec.toFixed(2)}`,
      '-filter_complex',
      `[1:a]lowpass=f=680,afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(0, totalDurationSec - 2).toFixed(2)}:d=2[bed];[0:a][bed]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`,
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
    input.onProgress(90, 'burning_subtitles', 'Embedding keyword-highlighted subtitles into final MP4');
    await runCommand(
      'ffmpeg',
      [
        '-y',
        '-threads', '2',
        '-i', 'merged_audio.mp4',
        '-vf', 'ass=subtitles.ass',
        '-c:v', 'libx264',
        '-preset', preset,
        '-crf', crf,
        '-threads', '2',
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

  // Run mandatory QA inspection before declaring the render complete
  let qaSummary: SceneQaReport | undefined;
  if (input.qaEnabled ?? true) {
    input.onProgress(96, 'burning_subtitles', 'Running automated QA inspection (ffprobe + blackdetect)');
    qaSummary = await inspectRenderedVideo({
      mp4Path,
      title: input.projectTitle,
      topic: input.topic || input.projectTitle,
      narrationSummary: syncedScenes.map((s) => `${s.title}: ${s.narrationText}`).join('\n'),
      expectedDurationSec: totalDurationSec,
    });
  }

  // Clean up heavy intermediate files immediately to stay lean & ephemeral
  try {
    fs.rmSync(framesRoot, { recursive: true, force: true });
    for (const c of sceneClips) fs.rmSync(c, { force: true });
    fs.rmSync(mergedNoSubPath, { force: true });
    fs.rmSync(audioMixedPath, { force: true });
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
    fps: outputFps,
    qaSummary,
  };
}
