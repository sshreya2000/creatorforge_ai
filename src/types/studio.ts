export type ContentCategory =
  | 'Artificial Intelligence'
  | 'Java & Backend Engineering'
  | 'Cloud & DevOps'
  | 'System Design';

export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export type VideoType = 'YouTube Long Video' | 'YouTube Short' | 'Instagram Reel';

export type AspectRatio = '16:9' | '9:16' | '1:1';

export type VisualStyle =
  | 'Modern Technical Explainer'
  | 'Blueprint Architecture'
  | 'Code Walkthrough Focus'
  | 'High-Contrast Editorial';

export type NarrationVoice = 'Kore' | 'Zephyr' | 'Aoede' | 'Leda' | 'Sulafat';

export type RenderEngine = 'ai-3d-video' | 'hybrid-3d-svg' | 'svg-fast';

export type GenerationQuality = 'draft' | 'standard' | 'premium';

export type SceneVisualMode = 'ai_3d_video' | 'motion_graphic' | 'code_overlay';

export interface PresenterProfile {
  id: string;
  name: string;
  role: string;
  appearancePrompt: string;
  clothingPrompt: string;
  personalityPrompt: string;
  voice: NarrationVoice;
  referenceImageBase64?: string;
  referenceImageMimeType?: string;
  generatedAt?: string;
}

export interface SceneQaReport {
  score: number; // 0..100
  passed: boolean;
  issues: string[];
  recommendations: string[];
  checkedBy: string;
  checkedAt: string;
  technicalChecks: {
    hasVideo: boolean;
    hasAudio: boolean;
    durationSec: number;
    width?: number;
    height?: number;
    fps?: number;
    blackFrameRatio?: number;
  };
}

export interface VideoGenerationOptions {
  renderEngine: RenderEngine;
  generationQuality: GenerationQuality;
  useFemalePresenter: boolean;
  characterConsistency: boolean;
  cinematicTransitions: boolean;
  includeSfx: boolean;
  qaEnabled: boolean;
  maxQaRetries: number;
  candidatesPerScene: number;
  visualComplexity: 'standard' | 'high' | 'cinematic';
}

export type ProjectStatus =
  | 'Draft'
  | 'Script Ready'
  | 'Storyboard Ready'
  | 'Narrated'
  | 'Rendering'
  | 'Completed'
  | 'Failed'
  | 'Approved';

export type VisualType =
  | 'title_intro'
  | 'animated_text'
  | 'code_walkthrough'
  | 'architecture_diagram'
  | 'flowchart'
  | 'api_request_response'
  | 'database_interaction'
  | 'comparison'
  | 'step_by_step'
  | 'animated_icons'
  | 'conclusion';

export type SceneTransition = 'fade' | 'slideleft' | 'slideright' | 'wipeleft' | 'smoothleft';

export interface DiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  role: 'client' | 'gateway' | 'service' | 'cache' | 'database' | 'queue' | 'ai' | 'external';
  col: number; // 0..3 logical grid column
  row: number; // 0..2 logical grid row
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  style?: 'solid' | 'dashed';
  animated?: boolean;
}

export interface CodeBlock {
  language: string;
  filename?: string;
  code: string;
  highlightLines: number[];
  annotations?: Array<{ line: number; text: string }>;
}

export interface ApiExample {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  endpoint: string;
  requestHeaders?: string[];
  requestBody?: string;
  statusCode: number;
  responseBody: string;
}

export interface ComparisonData {
  leftTitle: string;
  leftPoints: string[];
  rightTitle: string;
  rightPoints: string[];
}

export interface StepItem {
  number: number;
  title: string;
  detail: string;
}

export interface StoryboardScene {
  id: string;
  order: number;
  title: string;
  narrationText: string;
  estimatedDurationSec: number;
  actualAudioDurationSec?: number;
  visualType: VisualType;
  visualDescription: string;
  onScreenText: string[];
  animationInstructions: string;
  transition: SceneTransition;
  highlightKeywords: string[];
  codeBlock?: CodeBlock;
  diagram?: {
    nodes: DiagramNode[];
    edges: DiagramEdge[];
  };
  apiExample?: ApiExample;
  comparison?: ComparisonData;
  steps?: StepItem[];
  // Transient runtime audio (never saved to permanent storage)
  audioBase64?: string;
  audioMimeType?: string;
  audioVoice?: NarrationVoice;
  audioGeneratedAt?: string;
  // Cinematic 3D AI video direction fields
  videoPrompt?: string;
  cameraMovement?: string;
  environmentDescription?: string;
  characterAction?: string;
  transitionToNext?: string;
  soundEffects?: string[];
  kidFriendlyAnalogy?: string;
  visualMode?: SceneVisualMode;
  // Ephemeral scene opening-frame image (stored in IndexedDB, never localStorage)
  sceneImageBase64?: string;
  sceneImageMimeType?: string;
  sceneImageApproved?: boolean;
  sceneImageGeneratedAt?: string;
  // Ephemeral generated AI 3D video clip
  generatedClipBase64?: string;
  generatedClipMimeType?: string;
  generatedClipModel?: string;
  generatedClipAt?: string;
  qaReport?: SceneQaReport;
}

export interface ScriptSection {
  id: string;
  heading: string;
  narration: string;
  visualHint: string;
  durationSec: number;
}

export interface VideoScript {
  title: string;
  hook: string;
  sections: ScriptSection[];
  conclusion: string;
  callToAction: string;
  fullText: string;
  estimatedTotalSec: number;
  codeSnippetNotes?: string;
  generatedAt: string;
  modelUsed: string;
  providerUsed: 'vertex-ai' | 'gemini-api';
  tokenUsage: {
    inputTokens: number;
    outputTokens: number;
  };
}

export interface SubtitleCue {
  index: number;
  sceneId: string;
  startSec: number;
  endSec: number;
  text: string;
  keywords: string[];
}

export interface RenderJob {
  id: string;
  projectId: string;
  projectTitle: string;
  status: 'queued' | 'rendering_frames' | 'mixing_audio' | 'burning_subtitles' | 'completed' | 'failed' | 'expired';
  progress: number;
  stageMessage: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: number;
  includeSubtitles: boolean;
  includeMusicBed: boolean;
  totalDurationSec: number;
  estimatedCostUsd: number;
  renderDurationSec?: number;
  outputSizeBytes?: number;
  error?: string;
  retries: number;
  createdAt: string;
  completedAt?: string;
  expiresAt?: string;
  downloadUrl?: string;
  downloadedCount: number;
  renderEngine?: RenderEngine;
  qaSummary?: SceneQaReport;
}

export interface UsageRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  operation: 'script' | 'storyboard' | 'narration' | 'render';
  provider: string;
  units: number;
  unitLabel: string;
  estimatedCostUsd: number;
  isActualBilled: boolean;
  timestamp: string;
}

export interface StudioSettings {
  aiProviderPreference: 'vertex-ai-auto' | 'gemini-api';
  ttsProviderPreference: 'gemini-tts' | 'cloud-tts';
  defaultLanguage: string;
  defaultVoice: NarrationVoice;
  defaultVoiceStyle: string;
  defaultVisualStyle: VisualStyle;
  defaultSubtitlePosition: 'bottom' | 'center-lower';
  defaultSubtitleFontScale: number;
  monthlyBudgetUsd: number;
  maxRetriesPerJob: number;
  burnSubtitlesDefault: boolean;
  ambientMusicDefault: boolean;
  autoDeleteRenderedSeconds: number;
  gcpProjectId: string;
  gcpRegion: string;
}

export interface VideoProject {
  id: string;
  title: string;
  topic: string;
  customPrompt?: string;
  category: ContentCategory;
  targetAudience: string;
  difficulty: Difficulty;
  language: string;
  videoType: VideoType;
  targetDurationSec: number;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  narrationVoice: NarrationVoice;
  narrationStyle: string;
  targetPlatform: 'YouTube' | 'Instagram' | 'Cross-Platform';
  status: ProjectStatus;
  script?: VideoScript;
  scenes: StoryboardScene[];
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  estimatedCostUsd: number;
  lastRenderJobId?: string;
  lastExportAt?: string;
  exportCount: number;
  presenter?: PresenterProfile;
  generationOptions?: VideoGenerationOptions;
}

export type ActiveNavSection =
  | 'dashboard'
  | 'create'
  | 'projects'
  | 'script'
  | 'storyboard'
  | 'render'
  | 'jobs'
  | 'library'
  | 'usage'
  | 'settings';
