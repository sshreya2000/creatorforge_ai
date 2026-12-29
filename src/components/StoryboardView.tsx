import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCheck,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Wand2,
} from 'lucide-react';
import { SceneVisualPreview } from './SceneVisualPreview';
import { estimateStoryboardCost, formatDuration, formatUsd } from '../lib/cost';
import { requestGenerateSceneImage, requestGenerateStoryboard } from '../services/api';
import type {
  SceneTransition,
  SceneVisualMode,
  StoryboardScene,
  VideoProject,
  VisualType,
} from '../types/studio';

interface StoryboardViewProps {
  project: VideoProject | null;
  autoTrigger?: boolean;
  onAutoTriggerConsumed?: () => void;
  onUpdateProject: (updated: VideoProject) => void;
  onLogUsage: (entry: {
    projectId: string;
    projectTitle: string;
    operation: 'storyboard';
    provider: string;
    units: number;
    unitLabel: string;
    estimatedCostUsd: number;
  }) => void;
  onProceedToRender: () => void;
  onSelectProjectPrompt: () => void;
}

const VISUAL_TYPE_OPTIONS: Array<{ value: VisualType; label: string }> = [
  { value: 'title_intro', label: 'Title Introduction' },
  { value: 'animated_text', label: 'Animated Text' },
  { value: 'code_walkthrough', label: 'Code Walkthrough' },
  { value: 'architecture_diagram', label: 'Architecture Diagram' },
  { value: 'flowchart', label: 'Flowchart' },
  { value: 'api_request_response', label: 'API Request / Response' },
  { value: 'database_interaction', label: 'Database Interaction' },
  { value: 'comparison', label: 'Comparison Screen' },
  { value: 'step_by_step', label: 'Step-by-Step Guide' },
  { value: 'animated_icons', label: 'Animated Concepts' },
  { value: 'conclusion', label: 'Conclusion & CTA' },
];

export function StoryboardView({
  project,
  autoTrigger,
  onAutoTriggerConsumed,
  onUpdateProject,
  onLogUsage,
  onProceedToRender,
  onSelectProjectPrompt,
}: StoryboardViewProps) {
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    project?.scenes[0]?.id ?? null
  );
  const [generating, setGenerating] = useState(false);
  const [generatingImageSceneId, setGeneratingImageSceneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targetSceneCount, setTargetSceneCount] = useState(10);

  useEffect(() => {
    if (project && project.scenes.length > 0 && !project.scenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(project.scenes[0].id);
    }
  }, [project, selectedSceneId]);

  const handleGenerateStoryboard = async () => {
    if (!project) return;
    const sourceScript = project.script?.fullText || project.topic;
    if (!sourceScript || sourceScript.trim().length < 20) {
      setError('Generate or write a script first before creating the storyboard.');
      return;
    }

    setError(null);
    setGenerating(true);
    try {
      const result = await requestGenerateStoryboard({
        title: project.title,
        topic: project.topic,
        category: project.category,
        aspectRatio: project.aspectRatio,
        visualStyle: project.visualStyle,
        scriptText: sourceScript,
        targetSceneCount,
      });

      const tokens = result.tokenUsage.inputTokens + result.tokenUsage.outputTokens;
      const runCost =
        (result.tokenUsage.inputTokens / 1000) * 0.00015 +
        (result.tokenUsage.outputTokens / 1000) * 0.0006;

      onLogUsage({
        projectId: project.id,
        projectTitle: project.title,
        operation: 'storyboard',
        provider: result.providerUsed === 'vertex-ai' ? 'Vertex AI / Gemini' : 'Gemini API (Server)',
        units: tokens,
        unitLabel: 'tokens',
        estimatedCostUsd: Number(runCost.toFixed(5)),
      });

      onUpdateProject({
        ...project,
        scenes: result.scenes,
        status: 'Storyboard Ready',
        updatedAt: new Date().toISOString(),
        estimatedCostUsd: Number((project.estimatedCostUsd + runCost).toFixed(5)),
      });
      setSelectedSceneId(result.scenes[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate storyboard.');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (autoTrigger && project && project.script && !generating) {
      onAutoTriggerConsumed?.();
      void handleGenerateStoryboard();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTrigger]);

  if (!project) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-12 text-center">
        <p className="font-display text-lg font-semibold text-slate-100">No project selected</p>
        <p className="mt-1.5 text-sm text-slate-400">
          Pick a project to edit scenes, code walkthroughs, and animated architecture diagrams.
        </p>
        <button
          onClick={onSelectProjectPrompt}
          className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
        >
          Go to Projects
        </button>
      </div>
    );
  }

  const scenes = project.scenes;
  const activeIndex = Math.max(
    0,
    scenes.findIndex((s) => s.id === selectedSceneId)
  );
  const activeScene = scenes[activeIndex];
  const totalSec = scenes.reduce(
    (acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec),
    0
  );
  const sbCost = estimateStoryboardCost(project.script?.fullText || project.topic);

  const updateScene = (id: string, patch: Partial<StoryboardScene>) => {
    onUpdateProject({
      ...project,
      scenes: scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleGenerateSceneImage = async (scene: StoryboardScene) => {
    setError(null);
    setGeneratingImageSceneId(scene.id);
    try {
      const prompt =
        scene.videoPrompt?.trim() ||
        `${scene.title}. ${scene.visualDescription}. ${scene.animationInstructions}`;
      const res = await requestGenerateSceneImage({
        prompt,
        aspectRatio: project.aspectRatio,
        useFemalePresenter: project.generationOptions?.useFemalePresenter ?? true,
        characterConsistency: project.generationOptions?.characterConsistency ?? true,
        referenceImageBase64: project.presenter?.referenceImageBase64,
        referenceImageMimeType: project.presenter?.referenceImageMimeType,
      });

      onUpdateProject({
        ...project,
        presenter: res.presenter?.referenceImageBase64 ? res.presenter : project.presenter,
        scenes: scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                sceneImageBase64: res.imageBase64,
                sceneImageMimeType: res.mimeType,
                sceneImageApproved: false,
                sceneImageGeneratedAt: new Date().toISOString(),
                generatedClipBase64: undefined,
                generatedClipMimeType: undefined,
                generatedClipModel: undefined,
                generatedClipAt: undefined,
              }
            : s
        ),
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate scene image.');
    } finally {
      setGeneratingImageSceneId(null);
    }
  };

  const handleApproveAllImages = () => {
    onUpdateProject({
      ...project,
      scenes: scenes.map((s) =>
        s.visualMode === 'ai_3d_video' && s.sceneImageBase64
          ? { ...s, sceneImageApproved: true }
          : s
      ),
      updatedAt: new Date().toISOString(),
    });
  };

  const unapprovedReadyCount = scenes.filter(
    (s) => s.visualMode === 'ai_3d_video' && Boolean(s.sceneImageBase64) && !s.sceneImageApproved
  ).length;

  const moveScene = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= scenes.length) return;
    const copy = [...scenes];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    const reordered = copy.map((s, i) => ({ ...s, order: i + 1 }));
    onUpdateProject({ ...project, scenes: reordered, updatedAt: new Date().toISOString() });
  };

  const addBlankScene = () => {
    const newScene: StoryboardScene = {
      id: `sc-${Date.now()}`,
      order: scenes.length + 1,
      title: 'Key Concept Highlight',
      narrationText: 'Summarize the core takeaway clearly for the viewer.',
      estimatedDurationSec: 9,
      visualType: 'animated_text',
      visualDescription: 'Clean animated callout points.',
      onScreenText: ['Key Engineering Takeaway'],
      animationInstructions: 'Fade and slide text upward.',
      transition: 'fade',
      highlightKeywords: [],
    };
    onUpdateProject({
      ...project,
      scenes: [...scenes, newScene],
      updatedAt: new Date().toISOString(),
    });
    setSelectedSceneId(newScene.id);
  };

  const deleteScene = (id: string) => {
    const next = scenes.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i + 1 }));
    onUpdateProject({ ...project, scenes: next, updatedAt: new Date().toISOString() });
    if (selectedSceneId === id) setSelectedSceneId(next[0]?.id ?? null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[12px] text-slate-400 font-mono tabular-nums">
            {scenes.length} scenes · {formatDuration(totalSec)} total · {project.aspectRatio}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-100">{project.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={targetSceneCount}
            onChange={(e) => setTargetSceneCount(Number(e.target.value))}
            aria-label="Target scene count"
            className="rounded-lg border border-slate-700/80 bg-[#0F1522] px-2.5 py-2 text-[12.5px] text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value={6}>6 scenes</option>
            <option value={8}>8 scenes</option>
            <option value={10}>10 scenes (Recommended)</option>
            <option value={12}>12 scenes (Deep Dive)</option>
            <option value={16}>16 scenes (Full Long-Form)</option>
            <option value={24}>24 scenes (Very Detailed)</option>
          </select>
          <button
            disabled={generating}
            onClick={handleGenerateStoryboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3.5 py-2 text-[13px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {generating ? 'Generating...' : scenes.length ? 'Rebuild with AI' : 'Generate Storyboard'}
          </button>
          {scenes.length > 0 && unapprovedReadyCount > 0 && (
            <button
              onClick={handleApproveAllImages}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-[13px] font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              <CheckCheck className="h-4 w-4" />
              Approve All ({unapprovedReadyCount})
            </button>
          )}
          {scenes.length > 0 && (
            <button
              onClick={onProceedToRender}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-500"
            >
              Voiceover & Export
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {scenes.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-10 text-center">
          <p className="font-display text-lg font-semibold text-slate-100">
            Convert your script into animated scenes
          </p>
          <p className="mt-1.5 text-sm text-slate-400 max-w-lg mx-auto">
            AI generates structured JSON scenes for Java code walkthroughs, architecture diagrams, comparisons, API examples, and step-by-step timelines.
          </p>
          <p className="mt-3 font-mono text-xs text-slate-500 tabular-nums">
            Estimated AI cost before run: {formatUsd(sbCost.estimatedCostUsd)}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              disabled={generating}
              onClick={handleGenerateStoryboard}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {generating ? 'Building Storyboard...' : 'Generate Storyboard'}
            </button>
            <button
              onClick={addBlankScene}
              className="rounded-lg border border-slate-700/80 px-4 py-2.5 text-sm text-slate-200 hover:bg-slate-800"
            >
              Add Scene Manually
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Scene list sidebar */}
          <div className="lg:col-span-4 rounded-xl border border-slate-800/80 bg-[#0F1522] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80">
              <span className="text-[13px] font-medium text-slate-200">Scenes</span>
              <button
                onClick={addBlankScene}
                className="inline-flex items-center gap-1 text-[12px] text-blue-400 hover:text-blue-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
            <div className="divide-y divide-slate-800/70 max-h-[640px] overflow-y-auto">
              {scenes.map((scene, idx) => {
                const isSelected = activeScene?.id === scene.id;
                return (
                  <div
                    key={scene.id}
                    className={`p-3.5 transition-colors ${isSelected ? 'bg-blue-600/12' : 'hover:bg-slate-800/35'}`}
                  >
                    <button
                      onClick={() => setSelectedSceneId(scene.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px] font-mono text-slate-500 tabular-nums">
                        <span>Scene {String(idx + 1).padStart(2, '0')}</span>
                        <span>{Math.round(scene.actualAudioDurationSec ?? scene.estimatedDurationSec)}s</span>
                      </div>
                      <p className="mt-1 text-[13.5px] font-semibold text-slate-100 truncate">
                        {scene.title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-slate-400">
                        {VISUAL_TYPE_OPTIONS.find((o) => o.value === scene.visualType)?.label ?? scene.visualType}
                        {scene.visualMode === 'ai_3d_video'
                          ? scene.sceneImageApproved
                            ? ' · Image approved'
                            : scene.sceneImageBase64
                              ? ' · Needs approval'
                              : ' · Needs image'
                          : ' · Drawn graphic'}
                        {scene.audioBase64 ? ' · Voice ready' : ''}
                      </p>
                    </button>
                    <div className="mt-2 flex items-center gap-1">
                      <button
                        disabled={idx === 0}
                        onClick={() => moveScene(idx, -1)}
                        className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-30"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        disabled={idx === scenes.length - 1}
                        onClick={() => moveScene(idx, 1)}
                        className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-30"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => deleteScene(scene.id)}
                        className="ml-auto p-1 rounded text-slate-500 hover:text-red-400"
                        title="Delete scene"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Scene editor + live preview */}
          {activeScene && (
            <div className="lg:col-span-8 space-y-5">
              {activeScene.visualMode === 'ai_3d_video' ? (
                <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-semibold text-slate-100">
                        3D AI Scene Preview
                      </p>
                      <p className="text-[11.5px] text-slate-400">
                        {activeScene.sceneImageApproved
                          ? 'Approved for Veo 3D animation'
                          : activeScene.sceneImageBase64
                            ? 'Review this 3D frame and approve it before generating video'
                            : 'Generate the 3D opening frame using the Maya presenter reference'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={generatingImageSceneId === activeScene.id}
                        onClick={() => handleGenerateSceneImage(activeScene)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3 py-1.5 text-[12px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {generatingImageSceneId === activeScene.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : activeScene.sceneImageBase64 ? (
                          <RefreshCw className="h-3.5 w-3.5" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5" />
                        )}
                        {generatingImageSceneId === activeScene.id
                          ? 'Generating 3D Frame...'
                          : activeScene.sceneImageBase64
                            ? 'Regenerate Image'
                            : 'Generate 3D Image'}
                      </button>
                      {activeScene.sceneImageBase64 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateScene(activeScene.id, {
                              sceneImageApproved: !activeScene.sceneImageApproved,
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                            activeScene.sceneImageApproved
                              ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'bg-blue-600 text-white hover:bg-blue-500'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {activeScene.sceneImageApproved ? 'Approved' : 'Approve Image'}
                        </button>
                      )}
                    </div>
                  </div>

                  {activeScene.sceneImageBase64 ? (
                    <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0B0F17] flex items-center justify-center">
                      <img
                        src={`data:${activeScene.sceneImageMimeType || 'image/png'};base64,${activeScene.sceneImageBase64}`}
                        alt={`Scene ${activeIndex + 1} 3D frame`}
                        className="max-h-[440px] w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-700/80 bg-[#0B0F17] p-8 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-200">{activeScene.title}</p>
                      <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
                        {activeScene.videoPrompt || activeScene.visualDescription}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <SceneVisualPreview
                  scene={activeScene}
                  aspectRatio={project.aspectRatio}
                  visualStyle={project.visualStyle}
                  projectTitle={project.title}
                  sceneNumber={activeIndex + 1}
                  totalScenes={scenes.length}
                  progress={0.85}
                />
              )}

              <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">Scene Title</label>
                    <input
                      value={activeScene.title}
                      onChange={(e) => updateScene(activeScene.id, { title: e.target.value })}
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">
                      Duration (sec)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={60}
                      value={Math.round(activeScene.estimatedDurationSec)}
                      onChange={(e) =>
                        updateScene(activeScene.id, {
                          estimatedDurationSec: Math.max(3, Number(e.target.value) || 8),
                        })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 font-mono tabular-nums text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">Visual Mode</label>
                    <select
                      value={activeScene.visualMode || 'motion_graphic'}
                      onChange={(e) =>
                        updateScene(activeScene.id, {
                          visualMode: e.target.value as SceneVisualMode,
                        })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ai_3d_video">AI 3D Video (Veo)</option>
                      <option value="motion_graphic">Motion Graphic (Drawn)</option>
                      <option value="code_overlay">Code Overlay (Drawn)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">Visual Type</label>
                    <select
                      value={activeScene.visualType}
                      onChange={(e) =>
                        updateScene(activeScene.id, { visualType: e.target.value as VisualType })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      {VISUAL_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">Transition</label>
                    <select
                      value={activeScene.transition}
                      onChange={(e) =>
                        updateScene(activeScene.id, { transition: e.target.value as SceneTransition })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="fade">Smooth Fade</option>
                      <option value="slideleft">Slide Left</option>
                      <option value="slideright">Slide Right</option>
                      <option value="wipeleft">Wipe Left</option>
                      <option value="smoothleft">Soft Push</option>
                    </select>
                  </div>
                </div>

                {activeScene.visualMode === 'ai_3d_video' && (
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">
                      AI Visual Prompt (editing clears approval & old video clip)
                    </label>
                    <textarea
                      rows={3}
                      value={activeScene.videoPrompt || ''}
                      onChange={(e) =>
                        updateScene(activeScene.id, {
                          videoPrompt: e.target.value,
                          sceneImageApproved: false,
                          generatedClipBase64: undefined,
                          generatedClipMimeType: undefined,
                          generatedClipModel: undefined,
                          generatedClipAt: undefined,
                        })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-medium text-slate-400 mb-1">
                    Narration Text (used for AI voiceover & subtitles)
                  </label>
                  <textarea
                    rows={3}
                    value={activeScene.narrationText}
                    onChange={(e) =>
                      updateScene(activeScene.id, { narrationText: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-slate-400 mb-1">
                    On-Screen Bullet Callouts (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={(activeScene.onScreenText || []).join('\n')}
                    onChange={(e) =>
                      updateScene(activeScene.id, {
                        onScreenText: e.target.value.split('\n').filter(Boolean),
                      })
                    }
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                {activeScene.visualType === 'code_walkthrough' && (
                  <div>
                    <label className="block text-[12px] font-medium text-slate-400 mb-1">
                      Code Snippet (line-by-line animated walkthrough)
                    </label>
                    <textarea
                      rows={8}
                      value={activeScene.codeBlock?.code || ''}
                      onChange={(e) =>
                        updateScene(activeScene.id, {
                          codeBlock: {
                            language: activeScene.codeBlock?.language || 'java',
                            filename: activeScene.codeBlock?.filename || 'Example.java',
                            code: e.target.value,
                            highlightLines: activeScene.codeBlock?.highlightLines || [1],
                            annotations: activeScene.codeBlock?.annotations,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 font-mono text-[12.5px] text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-medium text-slate-400 mb-1">
                    Highlighted Technical Subtitle Keywords (comma separated)
                  </label>
                  <input
                    value={(activeScene.highlightKeywords || []).join(', ')}
                    onChange={(e) =>
                      updateScene(activeScene.id, {
                        highlightKeywords: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
