import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SERVER_CONFIG } from '../config';
import { mergeClipsPairwise, type FfmpegRunner, type MergeNode } from '../render/ffmpegRenderer';
import { buildSceneSvg } from '../render/svgSceneBuilder';

for (const sceneCount of [2, 5, 10, 24]) {
  test(`Pairwise xfade merge for ${sceneCount} scenes preserves duration, transitions, audio sync, and cleans intermediates`, async () => {
    const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), `cf-xfade-${sceneCount}-`));
    try {
      const transitionDur = 0.5;
      const durations = Array.from({ length: sceneCount }, (_, i) => 4 + (i % 4));
      const transitions = Array.from({ length: sceneCount }, (_, i) =>
        i % 2 === 0 ? 'fade' : 'slideleft'
      );

      const nodes: MergeNode[] = durations.map((durationSec, idx) => {
        const clipPath = path.join(jobDir, `clip_${idx}.mp4`);
        fs.writeFileSync(clipPath, `scene-${idx}`);
        return { clipPath, durationSec, lastSceneIndex: idx };
      });

      const recordedCalls: Array<{ args: string[] }> = [];
      const mockRunner: FfmpegRunner = async (cmd, args) => {
        assert.equal(cmd, 'ffmpeg');
        recordedCalls.push({ args });

        // Must never open more than 2 inputs in a single FFmpeg call
        const inputCount = args.filter((a) => a === '-i').length;
        assert.equal(inputCount, 2);

        // Must enforce -threads 2
        const threadIdx = args.indexOf('-threads');
        assert.ok(threadIdx !== -1 && args[threadIdx + 1] === '2');

        const outPath = args[args.length - 1];
        fs.writeFileSync(outPath, 'merged');
      };

      const outputPath = path.join(jobDir, 'merged_raw.mp4');
      const finalDuration = await mergeClipsPairwise({
        nodes,
        transitions,
        transitionDur,
        jobDir,
        outputPath,
        preset: 'veryfast',
        crf: '20',
        threads: 2,
        runner: mockRunner,
      });

      // Exact expected duration: sum(durations) - (N - 1) * transitionDur
      const expectedDuration =
        durations.reduce((a, b) => a + b, 0) - (sceneCount - 1) * transitionDur;
      assert.ok(Math.abs(finalDuration - expectedDuration) < 1e-6);

      // Binary tree of N leaves has exactly N - 1 pairwise merges
      assert.equal(recordedCalls.length, sceneCount - 1);
      assert.equal(fs.existsSync(outputPath), true);

      // Every call trims left audio to match video offset and concats without acrossfade
      for (const call of recordedCalls) {
        const fcIdx = call.args.indexOf('-filter_complex');
        assert.ok(fcIdx !== -1);
        const fc = call.args[fcIdx + 1];
        assert.match(fc, /xfade=transition=(fade|dissolve|smoothleft|smoothright):duration=0\.5:offset=/);
        assert.match(fc, /\[0:a\]atrim=0:[0-9.]+,asetpts=PTS-STARTPTS\[a0\]/);
        assert.match(fc, /\[a0\]\[a1\]concat=n=2:v=0:a=1\[aout\]/);
      }

      // All intermediate merge_r*.mp4 files must be cleaned up
      const remainingIntermediates = fs
        .readdirSync(jobDir)
        .filter((f) => f.startsWith('merge_r'));
      assert.deepEqual(remainingIntermediates, []);
    } finally {
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  });
}

test('Pairwise xfade cleans up intermediate files on FFmpeg failure', async () => {
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-xfade-fail-'));
  try {
    const nodes: MergeNode[] = [0, 1, 2, 3].map((idx) => {
      const clipPath = path.join(jobDir, `clip_${idx}.mp4`);
      fs.writeFileSync(clipPath, `scene-${idx}`);
      return { clipPath, durationSec: 5, lastSceneIndex: idx };
    });

    let callNum = 0;
    const failingRunner: FfmpegRunner = async (_cmd, args) => {
      callNum++;
      if (callNum === 2) {
        throw new Error('ffmpeg exited with code 1');
      }
      fs.writeFileSync(args[args.length - 1], 'merged');
    };

    await assert.rejects(
      () =>
        mergeClipsPairwise({
          nodes,
          transitions: ['fade', 'fade', 'fade', 'fade'],
          transitionDur: 0.5,
          jobDir,
          outputPath: path.join(jobDir, 'merged_raw.mp4'),
          preset: 'veryfast',
          crf: '20',
          runner: failingRunner,
        }),
      /ffmpeg exited with code 1/
    );

    const remainingIntermediates = fs
      .readdirSync(jobDir)
      .filter((f) => f.startsWith('merge_r'));
    assert.deepEqual(remainingIntermediates, []);
  } finally {
    fs.rmSync(jobDir, { recursive: true, force: true });
  }
});

test('maxConcurrentRenders is limited to 1', () => {
  assert.equal(SERVER_CONFIG.maxConcurrentRenders, 1);
});

test('buildSceneSvg renders full header title without truncation and uses thicker progress bar', () => {
  const svg = buildSceneSvg({
    scene: {
      id: 'sc-1',
      order: 1,
      title: 'Java Variables Explained for Everyone',
      narrationText: 'A variable is a labeled box in memory.',
      estimatedDurationSec: 6,
      visualType: 'animated_text',
      visualMode: 'motion_graphic',
      visualDescription: 'Box diagram',
      onScreenText: ['Memory Box', 'Data Type', 'Variable Name'],
      animationInstructions: 'Reveal each part',
      transition: 'slideleft',
      highlightKeywords: ['variable'],
    },
    width: 1080,
    height: 1920,
    visualStyle: 'Modern Technical Explainer',
    progress: 0.65,
    sceneNumber: 2,
    totalScenes: 10,
    projectTitle: 'Java Fundamentals for Everyone',
  });

  assert.match(svg, /Java Variables Explained/);
  assert.match(svg, /for Everyone/);
  assert.match(svg, /Java Fundamentals for/);
  assert.match(svg, /Everyone/);
  assert.match(svg, /height="10"/); // thicker progress bar on 9:16
  assert.match(svg, /Memory Box/);
});
