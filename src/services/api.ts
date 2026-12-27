import type {
  AspectRatio,
  ContentCategory,
  Difficulty,
  NarrationVoice,
  PresenterProfile,
  RenderEngine,
  RenderJob,
  GenerationQuality,
  StoryboardScene,
  VideoScript,
  VideoType,
  VisualStyle,
} from '../types/studio';

export interface ServerStatus {
  aiProvider: string;
  aiMode: 'vertex-ai' | 'gemini-api';
  aiModel: string;
  ttsProvider: string;
  ttsModel: string;
  storageMode: string;
  ffmpegEnabled: boolean;
  gcpProjectId: string | null;
  gcpRegion: string;
  tempStorage: { activeFiles: number; totalBytes: number };
  activeJobs: number;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const payload = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || `Request failed with status ${res.status}`);
  }
  return payload.data as T;
}

export async function fetchServerStatus(): Promise<ServerStatus> {
  const res = await fetch('/api/status');
  return parseJsonResponse<ServerStatus>(res);
}

export async function requestGenerateScript(params: {
  title: string;
  topic: string;
  customPrompt?: string;
  category: ContentCategory;
  targetAudience: string;
  difficulty: Difficulty;
  language: string;
  videoType: VideoType;
  targetDurationSec: number;
  action?: 'generate' | 'regenerate' | 'rewrite' | 'shorten' | 'expand' | 'improve';
  existingScript?: string;
}): Promise<VideoScript> {
  const res = await fetch('/api/ai/script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VideoScript>(res);
}

export async function requestGenerateStoryboard(params: {
  title: string;
  topic: string;
  category: ContentCategory;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  scriptText: string;
  targetSceneCount?: number;
}): Promise<{
  scenes: StoryboardScene[];
  tokenUsage: { inputTokens: number; outputTokens: number };
  providerUsed: 'vertex-ai' | 'gemini-api';
}> {
  const res = await fetch('/api/ai/storyboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function requestSynthesizeNarration(params: {
  text: string;
  voice: NarrationVoice;
  style?: string;
  language?: string;
}): Promise<{
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  characterCount: number;
  provider: 'gemini-tts' | 'cloud-tts';
  voice: NarrationVoice;
}> {
  const res = await fetch('/api/tts/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function requestPreviewSvg(params: {
  scene: StoryboardScene;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  progress: number;
  sceneNumber: number;
  totalScenes: number;
  projectTitle: string;
}): Promise<string> {
  const res = await fetch('/api/render/preview-svg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw new Error('Could not generate scene preview.');
  }
  return res.text();
}

export async function requestStartRender(params: {
  projectId: string;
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
}): Promise<RenderJob> {
  const sanitizedScenes = params.scenes.map((sc) => ({
    ...sc,
    sceneImageBase64: undefined,
    sceneImageMimeType: undefined,
  }));
  const res = await fetch('/api/render/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, scenes: sanitizedScenes }),
  });
  return parseJsonResponse<RenderJob>(res);
}

export async function fetchPresenter(): Promise<PresenterProfile> {
  const res = await fetch('/api/presenter');
  return parseJsonResponse<PresenterProfile>(res);
}

export async function requestGeneratePresenterRef(params?: {
  forceRegenerate?: boolean;
  customAppearanceNote?: string;
}): Promise<PresenterProfile> {
  const res = await fetch('/api/presenter/reference', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params || {}),
  });
  return parseJsonResponse<PresenterProfile>(res);
}

export async function requestGenerateSceneImage(params: {
  prompt: string;
  aspectRatio: AspectRatio;
  useFemalePresenter?: boolean;
  characterConsistency?: boolean;
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
}): Promise<{
  imageBase64: string;
  mimeType: string;
  presenter: PresenterProfile;
}> {
  const res = await fetch('/api/ai/scene-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function requestGenerateAi3dClip(params: {
  prompt: string;
  aspectRatio: AspectRatio;
  durationSec?: number;
  quality?: GenerationQuality;
  useFemalePresenter?: boolean;
  characterConsistency?: boolean;
  preferredEngine?: 'auto' | 'veo' | 'omni';
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
  sceneImageBase64?: string;
  sceneImageMimeType?: string;
}): Promise<{
  videoBase64: string;
  mimeType: string;
  modelUsed: string;
  providerUsed: 'veo-vertex-ai' | 'gemini-omni';
  durationSec: number;
  promptUsed: string;
}> {
  const res = await fetch('/api/ai/video-clip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export async function fetchRenderJobs(): Promise<RenderJob[]> {
  const res = await fetch('/api/render/jobs');
  return parseJsonResponse<RenderJob[]>(res);
}

export async function fetchRenderJob(jobId: string): Promise<RenderJob> {
  const res = await fetch(`/api/render/jobs/${encodeURIComponent(jobId)}`);
  return parseJsonResponse<RenderJob>(res);
}

export async function requestDeleteRenderJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/render/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res);
}

export async function requestExportSubtitles(params: {
  format: 'srt' | 'vtt';
  isVertical: boolean;
  scenes: StoryboardScene[];
}): Promise<{ content: string }> {
  const res = await fetch('/api/subtitles/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res);
}

export function triggerFileDownload(url: string, filename?: string): void {
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function verifyAndDownloadFile(url: string, filename?: string): Promise<void> {
  const headRes = await fetch(url, { method: 'HEAD' });
  if (!headRes.ok) {
    const errRes = await fetch(url.replace(/[?&]dl=1/, '')).catch(() => null);
    const payload = errRes
      ? await errRes.json().catch(() => ({ error: `Download failed (HTTP ${headRes.status})` }))
      : { error: `Download failed (HTTP ${headRes.status})` };
    throw new Error(payload.error || `Download failed (HTTP ${headRes.status})`);
  }
  triggerFileDownload(url, filename);
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  triggerFileDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
