import type { StoryboardScene, SubtitleCue } from '../types/studio';

function splitIntoChunks(text: string, maxChars: number): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const sentences = normalized.match(/[^.!?]+[.!?]*/g) ?? [normalized];
  const chunks: string[] = [];

  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length <= maxChars) {
      chunks.push(sentence);
    } else {
      const words = sentence.split(' ');
      let current = '';
      for (const word of words) {
        if ((current + ' ' + word).trim().length > maxChars && current) {
          chunks.push(current.trim());
          current = word;
        } else {
          current = (current + ' ' + word).trim();
        }
      }
      if (current) chunks.push(current.trim());
    }
  }
  return chunks;
}

export function buildSubtitleCues(
  scenes: StoryboardScene[],
  isVertical: boolean
): SubtitleCue[] {
  const maxChars = isVertical ? 42 : 76;
  const cues: SubtitleCue[] = [];
  let cursor = 0;
  let index = 1;

  for (const scene of scenes) {
    const duration = Math.max(2, scene.actualAudioDurationSec ?? scene.estimatedDurationSec);
    const chunks = splitIntoChunks(scene.narrationText, maxChars);
    if (chunks.length === 0) {
      cursor += duration;
      continue;
    }

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    let localCursor = cursor;
    for (let i = 0; i < chunks.length; i++) {
      const share = (chunks[i].length / totalLen) * duration;
      const startSec = Number(localCursor.toFixed(2));
      const endSec = i === chunks.length - 1
        ? Number((cursor + duration).toFixed(2))
        : Number((localCursor + share).toFixed(2));
      cues.push({
        index: index++,
        sceneId: scene.id,
        startSec,
        endSec: Math.max(startSec + 0.4, endSec),
        text: chunks[i],
        keywords: scene.highlightKeywords || [],
      });
      localCursor += share;
    }
    cursor += duration;
  }

  return cues;
}

function formatSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

function formatAssTime(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(totalCs / 360000);
  const m = Math.floor((totalCs % 360000) / 6000);
  const s = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function generateSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}`
    )
    .join('\n\n');
}

export function generateVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map(
      (cue) =>
        `${formatVttTime(cue.startSec)} --> ${formatVttTime(cue.endSec)}\n${cue.text}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, '\\N');
}

function highlightKeywordsAss(text: string, keywords: string[]): string {
  let out = escapeAssText(text);
  for (const kw of keywords.slice(0, 6)) {
    const clean = kw.trim();
    if (clean.length < 3) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b(${escaped})\\b`, 'gi');
    // ASS BGR color for bright cyan-blue highlight (#60A5FA -> &H00FAA560&)
    out = out.replace(re, '{\\c&H00FAA560&\\b1}$1{\\c&H00FFFFFF&\\b0}');
  }
  return out;
}

export function generateAss(
  cues: SubtitleCue[],
  width: number,
  height: number,
  position: 'bottom' | 'center-lower' = 'bottom',
  fontScale = 1
): string {
  const isVertical = height > width;
  const fontSize = Math.round((isVertical ? 44 : 34) * fontScale);
  const marginV = position === 'center-lower'
    ? Math.round(height * (isVertical ? 0.19 : 0.14))
    : Math.round(height * (isVertical ? 0.08 : 0.055));
  const marginLR = Math.round(width * 0.07);

  const header = `[Script Info]
Title: CreatorForge AI Subtitles
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans,${fontSize},&H00FFFFFF,&H00FAA560,&H00080C14,&HA00B0F17,0,0,0,0,100,100,0.4,0,3,10,0,2,${marginLR},${marginLR},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const lines = cues.map(
    (cue) =>
      `Dialogue: 0,${formatAssTime(cue.startSec)},${formatAssTime(cue.endSec)},Default,,0,0,0,,${highlightKeywordsAss(cue.text, cue.keywords)}`
  );

  return `${header}\n${lines.join('\n')}\n`;
}
