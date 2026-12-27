import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Play,
  Square,
  Trash2,
  Volume2,
  FileText,
} from 'lucide-react';
import { SceneVisualPreview } from './SceneVisualPreview';
import { estimateNarrationCost, estimateRenderCost, formatDuration, formatUsd } from '../lib/cost';
import { buildSubtitleCues, generateSrt, generateVtt } from '../lib/subtitles';
import {
  downloadTextFile,
  requestDeleteRenderJob,
  requestGenerateAi3dClip,
  requestGeneratePresenterRef,
  requestStartRender,
  requestSynthesizeNarration,
  verifyAndDownloadFile,
} from '../services/api';
import type {
  NarrationVoice,
  RenderEngine,
  RenderJob,
  StudioSettings,
  VideoProject,
  VisualStyle,
} from '../types/studio';

interface RenderPreviewViewProps {
  project: VideoProject | null;
  settings: StudioSettings;
  renderJobs: RenderJob[];
  onUpdateProject: (updated: VideoProject) => void;
  onJobCreated: (job: RenderJob) => void;
  onJobDeleted: (jobId: string) => void;
  onLogUsage: (entry: {
    projectId: string;
    projectTitle: string;
    operation: 'narration' | 'render';
    provider: string;
    units: number;
    unitLabel: string;
    estimatedCostUsd: number;
  }) => void;
  onGoToStoryboard: () => void;
}

export function RenderPreviewView({
  project,
  settings,
  renderJobs,
  onUpdateProject,
  onJobCreated,
  onJobDeleted,
  onLogUsage,
  onGoToStoryboard,
}: RenderPreviewViewProps) {
  const [includeSubtitles, setIncludeSubtitles] = useState(settings.burnSubtitlesDefault);
  const [includeMusicBed, setIncludeMusicBed] = useState(settings.ambientMusicDefault);
  const [renderEngine, setRenderEngine] = useState<RenderEngine>(
    project?.generationOptions?.renderEngine || 'hybrid-3d-svg'
  );
  const [cinematicTransitions, setCinematicTransitions] = useState(
    project?.generationOptions?.cinematicTransitions ?? true
  );
  const [qaEnabled, setQaEnabled] = useState(project?.generationOptions?.qaEnabled ?? true);
  const [generatingVoiceSceneId, setGeneratingVoiceSceneId] = useState<string | null>(null);
  const [generatingAllVoices, setGeneratingAllVoices] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [startingRender, setStartingRender] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [generatingPresenter, setGeneratingPresenter] = useState(false);
  const [generating3dAll, setGenerating3dAll] = useState(false);
  const [videoGenError, setVideoGenError] = useState<string | null>(null);

  // Interactive browser storyboard preview playback state
  const [playingPreview, setPlayingPreview] = useState(false);
  const [previewSceneIdx, setPreviewSceneIdx] = useState(0);
  const [previewProgress, setPreviewProgress] = useState(0.85);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      audioRef.current?.pause();
    };
  }, []);

  if (!project) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-12 text-center">
        <p className="font-display text-lg font-semibold text-slate-100">No project selected</p>
        <p className="mt-1.5 text-sm text-slate-400">
          Select a project to generate AI voiceover, preview scenes, and download your H.264 MP4.
        </p>
      </div>
    );
  }

  const scenes = project.scenes;
  const voicedCount = scenes.filter((s) => Boolean(s.audioBase64)).length;
  const totalChars = scenes.reduce((acc, s) => acc + s.narrationText.length, 0);
  const totalDurationSec = scenes.reduce(
    (acc, s) => acc + Math.max(3, s.actualAudioDurationSec ?? s.estimatedDurationSec),
    0
  );

  const ttsEst = estimateNarrationCost(totalChars);
  const renderEst = estimateRenderCost(totalDurationSec, project.aspectRatio);

  const projectJobs = renderJobs.filter((j) => j.projectId === project.id);
  const latestJob = projectJobs[0] ?? null;
  const activeJob = projectJobs.find((j) =>
    ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(j.status)
  );
  const readyMp4Job =
    latestJob && latestJob.status === 'completed' && latestJob.downloadUrl ? latestJob : null;

  const stopPreview = () => {
    setPlayingPreview(false);
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  const playScenePreview = (index: number, continueChain: boolean) => {
    if (!scenes[index]) {
      stopPreview();
      return;
    }
    if (timerRef.current) window.clearInterval(timerRef.current);
    audioRef.current?.pause();

    const sc = scenes[index];
    setPreviewSceneIdx(index);
    setPreviewProgress(0.05);
    setPlayingPreview(true);

    const durSec = Math.max(3, sc.actualAudioDurationSec ?? sc.estimatedDurationSec);
    const startMs = Date.now();

    if (sc.audioBase64) {
      const audio = new Audio(`data:${sc.audioMimeType || 'audio/wav'};base64,${sc.audioBase64}`);
      audioRef.current = audio;
      audio.play().catch(() => {
        // Autoplay fallback handled quietly
      });
    }

    timerRef.current = window.setInterval(() => {
      const elapsed = (Date.now() - startMs) / 1000;
      const pct = Math.min(1, elapsed / durSec);
      setPreviewProgress(pct);
      if (elapsed >= durSec) {
        if (timerRef.current) window.clearInterval(timerRef.current);
        if (continueChain && index + 1 < scenes.length) {
          playScenePreview(index + 1, true);
        } else {
          stopPreview();
          setPreviewProgress(0.9);
        }
      }
    }, 180);
  };

  const generateVoiceForScene = async (sceneId: string, currentProject: VideoProject): Promise<VideoProject> => {
    const sc = currentProject.scenes.find((s) => s.id === sceneId);
    if (!sc) return currentProject;

    setGeneratingVoiceSceneId(sceneId);
    setVoiceError(null);
    const res = await requestSynthesizeNarration({
      text: sc.narrationText,
      voice: currentProject.narrationVoice,
      style: currentProject.narrationStyle,
      language: currentProject.language,
    });

    const runCost = (res.characterCount / 1000) * 0.004;
    onLogUsage({
      projectId: currentProject.id,
      projectTitle: currentProject.title,
      operation: 'narration',
      provider: res.provider === 'cloud-tts' ? 'Cloud Text-to-Speech' : 'Gemini TTS (audio/wav)',
      units: res.characterCount,
      unitLabel: 'chars',
      estimatedCostUsd: Number(runCost.toFixed(5)),
    });

    const updatedScenes = currentProject.scenes.map((s) =>
      s.id === sceneId
        ? {
            ...s,
            audioBase64: res.audioBase64,
            audioMimeType: res.mimeType,
            audioVoice: res.voice,
            actualAudioDurationSec: res.durationSec,
            audioGeneratedAt: new Date().toISOString(),
          }
        : s
    );

    const allVoiced = updatedScenes.every((s) => Boolean(s.audioBase64));
    const nextProj: VideoProject = {
      ...currentProject,
      scenes: updatedScenes,
      status: allVoiced ? 'Narrated' : currentProject.status,
      updatedAt: new Date().toISOString(),
      estimatedCostUsd: Number((currentProject.estimatedCostUsd + runCost).toFixed(5)),
    };
    onUpdateProject(nextProj);
    setGeneratingVoiceSceneId(null);
    return nextProj;
  };

  const handleGenerateAllVoices = async () => {
    setVoiceError(null);
    setGeneratingAllVoices(true);
    let working = project;
    try {
      for (const sc of project.scenes) {
        if (sc.audioBase64) continue;
        working = await generateVoiceForScene(sc.id, working);
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Failed to generate narration audio.');
    } finally {
      setGeneratingVoiceSceneId(null);
      setGeneratingAllVoices(false);
    }
  };

  const handleSingleVoiceClick = async (sceneId: string) => {
    try {
      await generateVoiceForScene(sceneId, project);
    } catch (err) {
      setGeneratingVoiceSceneId(null);
      setVoiceError(err instanceof Error ? err.message : 'Failed to generate narration audio.');
    }
  };

  const handleGeneratePresenter = async (forceRegenerate = false) => {
    setVideoGenError(null);
    setGeneratingPresenter(true);
    try {
      const presenter = await requestGeneratePresenterRef({ forceRegenerate });
      onUpdateProject({
        ...project,
        presenter,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setVideoGenError(err instanceof Error ? err.message : 'Could not generate 3D presenter reference.');
    } finally {
      setGeneratingPresenter(false);
    }
  };

  const aiScenes = scenes.filter((s) => s.visualMode === 'ai_3d_video');
  const approvedAiScenes = aiScenes.filter((s) => Boolean(s.sceneImageBase64) && Boolean(s.sceneImageApproved));
  const unapprovedAiScenes = aiScenes.filter((s) => !s.sceneImageBase64 || !s.sceneImageApproved);
  const readyToAnimateAiScenes = approvedAiScenes.filter((s) => !s.generatedClipBase64);

  const handleGenerateAll3dClips = async () => {
    setVideoGenError(null);
    setGenerating3dAll(true);
    let working = project;
    try {
      if (!working.presenter?.referenceImageBase64) {
        const presenter = await requestGeneratePresenterRef({ forceRegenerate: false });
        working = {
          ...working,
          presenter,
          updatedAt: new Date().toISOString(),
        };
        onUpdateProject(working);
      }

      for (const sc of working.scenes) {
        if (sc.visualMode !== 'ai_3d_video') continue;
        if (!sc.sceneImageBase64 || !sc.sceneImageApproved) continue;
        if (sc.generatedClipBase64) continue;

        const prompt =
          sc.videoPrompt ||
          `${sc.title}. ${sc.visualDescription}. ${sc.animationInstructions}`;
        const clip = await requestGenerateAi3dClip({
          prompt,
          aspectRatio: working.aspectRatio,
          durationSec: Math.min(8, Math.max(4, Math.round(sc.estimatedDurationSec))),
          quality: 'standard',
          useFemalePresenter: true,
          characterConsistency: true,
          referenceImageBase64: working.presenter?.referenceImageBase64,
          referenceImageMimeType: working.presenter?.referenceImageMimeType,
          sceneImageBase64: sc.sceneImageBase64,
          sceneImageMimeType: sc.sceneImageMimeType,
        });
        working = {
          ...working,
          scenes: working.scenes.map((item) =>
            item.id === sc.id
              ? {
                  ...item,
                  generatedClipBase64: clip.videoBase64,
                  generatedClipMimeType: clip.mimeType,
                  generatedClipModel: clip.modelUsed,
                  generatedClipAt: new Date().toISOString(),
                }
              : item
          ),
          updatedAt: new Date().toISOString(),
        };
        onUpdateProject(working);
      }
    } catch (err) {
      setVideoGenError(err instanceof Error ? err.message : 'AI 3D clip generation failed.');
    } finally {
      setGenerating3dAll(false);
    }
  };

  const handleRenderMp4 = async () => {
    setRenderError(null);
    setStartingRender(true);
    stopPreview();
    try {
      const job = await requestStartRender({
        projectId: project.id,
        projectTitle: project.title,
        topic: project.topic,
        aspectRatio: project.aspectRatio,
        visualStyle: project.visualStyle,
        scenes: project.scenes,
        includeSubtitles,
        includeMusicBed,
        cinematicTransitions,
        renderEngine,
        qaEnabled,
        subtitlePosition: settings.defaultSubtitlePosition,
        subtitleFontScale: settings.defaultSubtitleFontScale,
      });

      onJobCreated(job);
      onLogUsage({
        projectId: project.id,
        projectTitle: project.title,
        operation: 'render',
        provider: 'FFmpeg Ephemeral Renderer',
        units: Math.round(job.totalDurationSec),
        unitLabel: 'video-sec',
        estimatedCostUsd: job.estimatedCostUsd,
      });

      onUpdateProject({
        ...project,
        status: 'Rendering',
        lastRenderJobId: job.id,
        updatedAt: new Date().toISOString(),
        estimatedCostUsd: Number((project.estimatedCostUsd + job.estimatedCostUsd).toFixed(5)),
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Could not start MP4 render job.');
    } finally {
      setStartingRender(false);
    }
  };

  const handleExportSubtitles = (format: 'srt' | 'vtt') => {
    const cues = buildSubtitleCues(scenes, project.aspectRatio === '9:16');
    const content = format === 'srt' ? generateSrt(cues) : generateVtt(cues);
    const slug = project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
    downloadTextFile(
      content,
      `${slug}.${format}`,
      format === 'srt' ? 'application/x-subrip' : 'text/vtt'
    );
  };

  const handleApprove = () => {
    onUpdateProject({
      ...project,
      status: 'Approved',
      approvedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDeleteTemp = async (jobId: string) => {
    await requestDeleteRenderJob(jobId);
    onJobDeleted(jobId);
  };

  const activePreviewScene = scenes[previewSceneIdx] ?? scenes[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[12px] text-slate-400 font-mono tabular-nums">
            {project.aspectRatio} · {formatDuration(totalDurationSec)} · {voicedCount}/{scenes.length} scenes voiced · {project.status}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-100">{project.title}</h1>
        </div>
        {project.scenes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleExportSubtitles('srt')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3 py-2 text-[12.5px] text-slate-200 hover:bg-slate-800"
            >
              <FileText className="h-3.5 w-3.5" />
              SRT
            </button>
            <button
              onClick={() => handleExportSubtitles('vtt')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3 py-2 text-[12.5px] text-slate-200 hover:bg-slate-800"
            >
              <FileText className="h-3.5 w-3.5" />
              VTT
            </button>
            <button
              onClick={handleApprove}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-[12.5px] font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              <CheckCircle2 className="h-4 w-4" />
              {project.status === 'Approved' ? 'Approved' : 'Approve'}
            </button>
          </div>
        )}
      </div>

      {scenes.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-12 text-center">
          <p className="font-display text-lg font-semibold text-slate-100">No storyboard scenes yet</p>
          <p className="mt-1.5 text-sm text-slate-400">
            Generate your storyboard scenes first before synthesizing voiceover and exporting the MP4.
          </p>
          <button
            onClick={onGoToStoryboard}
            className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            Open Storyboard
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Video Player / Live Preview */}
          <div className="xl:col-span-7 space-y-5">
            {readyMp4Job ? (
              <div className="rounded-xl border border-emerald-500/35 bg-[#0F1522] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-800/80">
                  <div>
                    <p className="text-[13.5px] font-semibold text-slate-100">
                      Rendered H.264 MP4 Ready for Download
                    </p>
                    <p className="text-[12px] text-slate-400 font-mono tabular-nums">
                      {readyMp4Job.width}×{readyMp4Job.height} · {formatDuration(readyMp4Job.totalDurationSec)} ·{' '}
                      {((readyMp4Job.outputSizeBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB · rendered in {readyMp4Job.renderDurationSec}s
                    </p>
                  </div>
                  <button
                    onClick={() => handleDeleteTemp(readyMp4Job.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 px-2.5 py-1.5 text-[12px] text-slate-300 hover:bg-red-500/15 hover:text-red-300"
                    title="Delete temporary MP4 file immediately"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Temp File
                  </button>
                </div>

                <div className="bg-black flex items-center justify-center p-2">
                  <video
                    key={readyMp4Job.id}
                    src={readyMp4Job.downloadUrl}
                    controls
                    playsInline
                    onError={() =>
                      setRenderError('Could not load rendered MP4 stream. The temporary file may have expired — try re-rendering.')
                    }
                    className={
                      project.aspectRatio === '9:16'
                        ? 'max-h-[540px] w-auto rounded'
                        : 'w-full max-h-[480px] rounded'
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5 px-5 py-4 border-t border-slate-800/80">
                  <button
                    onClick={async () => {
                      setRenderError(null);
                      try {
                        await verifyAndDownloadFile(`${readyMp4Job.downloadUrl}?dl=1`);
                        onUpdateProject({
                          ...project,
                          exportCount: (project.exportCount || 0) + 1,
                          lastExportAt: new Date().toISOString(),
                        });
                      } catch (err) {
                        setRenderError(err instanceof Error ? err.message : 'MP4 download failed.');
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
                  >
                    <Download className="h-4 w-4" />
                    Download MP4 with Voiceover
                  </button>
                  <button
                    onClick={async () => {
                      setRenderError(null);
                      try {
                        await verifyAndDownloadFile(`/api/render/jobs/${readyMp4Job.id}/audio?dl=1`);
                      } catch (err) {
                        setRenderError(err instanceof Error ? err.message : 'Audio download failed.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3.5 py-2.5 text-[13px] text-slate-200 hover:bg-slate-800"
                  >
                    <Volume2 className="h-4 w-4" />
                    Voiceover (.wav)
                  </button>
                  <button
                    onClick={async () => {
                      setRenderError(null);
                      try {
                        await verifyAndDownloadFile(`/api/render/jobs/${readyMp4Job.id}/subtitles/srt?dl=1`);
                      } catch (err) {
                        setRenderError(err instanceof Error ? err.message : 'Subtitle download failed.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3.5 py-2.5 text-[13px] text-slate-200 hover:bg-slate-800"
                  >
                    Subtitles (.srt)
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-medium text-slate-200">
                    Interactive Scene Preview {playingPreview ? `(Scene ${previewSceneIdx + 1}/${scenes.length})` : ''}
                  </p>
                  <div className="flex items-center gap-2">
                    {playingPreview ? (
                      <button
                        onClick={stopPreview}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800"
                      >
                        <Square className="h-3.5 w-3.5" />
                        Stop
                      </button>
                    ) : (
                      <button
                        onClick={() => playScenePreview(0, true)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-1.5 text-[12px] font-medium text-slate-100 hover:bg-slate-700"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Play Full Preview
                      </button>
                    )}
                  </div>
                </div>

                {activePreviewScene && (
                  <>
                    <SceneVisualPreview
                      scene={activePreviewScene}
                      aspectRatio={project.aspectRatio}
                      visualStyle={project.visualStyle}
                      projectTitle={project.title}
                      sceneNumber={previewSceneIdx + 1}
                      totalScenes={scenes.length}
                      progress={previewProgress}
                    />
                    {includeSubtitles && (
                      <div className="rounded-lg bg-[#0B0F17] border border-slate-800/80 px-4 py-2.5 text-center text-[13px] text-slate-200">
                        {activePreviewScene.narrationText}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Render progress bar */}
            {activeJob && (
              <div className="rounded-xl border border-blue-500/40 bg-[#0F1522] p-5 space-y-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-100 flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                    Generating MP4 on server...
                  </span>
                  <span className="font-mono text-blue-300 tabular-nums">{activeJob.progress}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${activeJob.progress}%` }}
                  />
                </div>
                <p className="text-[12.5px] text-slate-400">{activeJob.stageMessage}</p>
              </div>
            )}

            {renderError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                {renderError}
              </div>
            )}

            {latestJob?.status === 'failed' && latestJob.error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                Last render failed: {latestJob.error}
              </div>
            )}

            {/* Export Options & Render Trigger */}
            <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 space-y-4">
              <h2 className="font-display text-[15px] font-semibold text-slate-100">
                Generate Downloadable MP4
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12px] text-slate-400 mb-1">Visual Style</label>
                  <select
                    value={project.visualStyle}
                    onChange={(e) =>
                      onUpdateProject({ ...project, visualStyle: e.target.value as VisualStyle })
                    }
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Modern Technical Explainer">Modern Technical Explainer</option>
                    <option value="Blueprint Architecture">Blueprint Architecture</option>
                    <option value="Code Walkthrough Focus">Code Walkthrough Focus</option>
                    <option value="High-Contrast Editorial">High-Contrast Editorial</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end space-y-2 text-[13px] text-slate-300">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSubtitles}
                      onChange={(e) => setIncludeSubtitles(e.target.checked)}
                      className="rounded border-slate-600 bg-[#0B0F17]"
                    />
                    Burn keyword-highlighted subtitles
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMusicBed}
                      onChange={(e) => setIncludeMusicBed(e.target.checked)}
                      className="rounded border-slate-600 bg-[#0B0F17]"
                    />
                    Mix subtle ambient music bed
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cinematicTransitions}
                      onChange={(e) => setCinematicTransitions(e.target.checked)}
                      className="rounded border-slate-600 bg-[#0B0F17]"
                    />
                    Cinematic transitions (xfade)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qaEnabled}
                      onChange={(e) => setQaEnabled(e.target.checked)}
                      className="rounded border-slate-600 bg-[#0B0F17]"
                    />
                    Automated QA inspection (ffprobe)
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-[12px] text-slate-400 mb-1">Render Engine</label>
                <select
                  value={renderEngine}
                  onChange={(e) => setRenderEngine(e.target.value as RenderEngine)}
                  className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="hybrid-3d-svg">Hybrid 3D + Code Overlays (1080p, Recommended)</option>
                  <option value="ai-3d-video">Full AI 3D Video (Veo 3.1 / Omni, 1080p)</option>
                  <option value="svg-fast">Fast Preview (720p Motion Graphics)</option>
                </select>
              </div>

              {renderEngine !== 'svg-fast' && (
                <div className="rounded-lg border border-slate-800/80 bg-[#0B0F17]/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {project.presenter?.referenceImageBase64 && (
                        <img
                          src={`data:${project.presenter.referenceImageMimeType || 'image/png'};base64,${project.presenter.referenceImageBase64}`}
                          alt="Maya presenter reference"
                          className="h-14 w-14 rounded-lg border border-slate-700/80 object-cover shrink-0"
                        />
                      )}
                      <div>
                        <p className="text-[12.5px] font-medium text-slate-200">
                          3D AI Clips ({aiScenes.filter((s) => Boolean(s.generatedClipBase64)).length}/{aiScenes.length} AI scenes ready)
                        </p>
                        <p className="text-[11.5px] text-slate-400">
                          {project.presenter?.referenceImageBase64
                            ? 'Maya Reference Locked (saved locally)'
                            : 'No Maya reference yet — will be created automatically if needed'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={generatingPresenter || generating3dAll}
                        onClick={() => handleGeneratePresenter(Boolean(project.presenter?.referenceImageBase64))}
                        className="rounded-md border border-slate-700 px-2.5 py-1.5 text-[12px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {generatingPresenter
                          ? 'Generating Maya...'
                          : project.presenter?.referenceImageBase64
                            ? 'Refresh Maya Ref'
                            : 'Generate Maya 3D Ref'}
                      </button>
                      <button
                        type="button"
                        disabled={generating3dAll || generatingPresenter || readyToAnimateAiScenes.length === 0}
                        onClick={handleGenerateAll3dClips}
                        className="rounded-md bg-indigo-600 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {generating3dAll
                          ? 'Generating 3D Clips...'
                          : `Generate 3D Clips (${readyToAnimateAiScenes.length} approved)`}
                      </button>
                    </div>
                  </div>
                  {unapprovedAiScenes.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
                      <span>
                        Needs image approval in Storyboard ({unapprovedAiScenes.length}):{' '}
                        {unapprovedAiScenes
                          .map((s) => `Scene ${s.order} (${s.title})`)
                          .join(', ')}
                      </span>
                      <button
                        type="button"
                        onClick={onGoToStoryboard}
                        className="underline font-medium hover:text-amber-100 shrink-0"
                      >
                        Review in Storyboard
                      </button>
                    </div>
                  )}
                  {videoGenError && (
                    <p className="text-[12px] text-rose-300">{videoGenError}</p>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                <p className="text-[12px] text-slate-400">
                  Estimated render cost:{' '}
                  <span className="font-mono text-slate-200 tabular-nums">{formatUsd(renderEst.estimatedCostUsd)}</span>
                  {' · '}Not permanently stored (auto-cleaned after download/TTL)
                </p>
                <button
                  disabled={startingRender || Boolean(activeJob)}
                  onClick={handleRenderMp4}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {startingRender || activeJob ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Film className="h-4 w-4" />
                  )}
                  {activeJob ? 'Rendering MP4...' : readyMp4Job ? 'Re-render MP4' : 'Render MP4 Video'}
                </button>
              </div>
              {voicedCount < scenes.length && (
                <p className="text-[12px] text-amber-300/90">
                  Tip: {scenes.length - voicedCount} scene{scenes.length - voicedCount > 1 ? 's' : ''} do not have AI voiceover yet. Generate voiceover on the right first so your downloaded MP4 includes narration.
                </p>
              )}
            </div>
          </div>

          {/* Right: AI Voiceover Narration Panel */}
          <div className="xl:col-span-5 rounded-xl border border-slate-800/80 bg-[#0F1522] overflow-hidden">
            <div className="p-5 border-b border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-[15px] font-semibold text-slate-100">
                  AI Voiceover Narration
                </h2>
                <span className="font-mono text-[12px] text-slate-400 tabular-nums">
                  {voicedCount}/{scenes.length} ready
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] text-slate-400 mb-1">Voice</label>
                  <select
                    value={project.narrationVoice}
                    onChange={(e) =>
                      onUpdateProject({
                        ...project,
                        narrationVoice: e.target.value as NarrationVoice,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-2.5 py-2 text-[13px] text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="Kore">Kore (Female · Firm Educator)</option>
                    <option value="Zephyr">Zephyr (Female · Bright Guide)</option>
                    <option value="Aoede">Aoede (Female · Breezy Host)</option>
                    <option value="Leda">Leda (Female · Youthful)</option>
                    <option value="Sulafat">Sulafat (Female · Warm)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    disabled={generatingAllVoices || Boolean(generatingVoiceSceneId)}
                    onClick={handleGenerateAllVoices}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[13px] font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingAllVoices ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                    {generatingAllVoices ? 'Generating...' : 'Generate All Voiceover'}
                  </button>
                </div>
              </div>

              <p className="text-[11.5px] text-slate-500 font-mono tabular-nums">
                Est. TTS cost for {totalChars} chars: {formatUsd(ttsEst.estimatedCostUsd)} · WAV returned in-memory
              </p>

              {voiceError && (
                <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  {voiceError}
                </p>
              )}
            </div>

            <div className="divide-y divide-slate-800/70 max-h-[540px] overflow-y-auto">
              {scenes.map((scene, idx) => {
                const isBusy = generatingVoiceSceneId === scene.id;
                return (
                  <div key={scene.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => {
                          setPreviewSceneIdx(idx);
                          setPreviewProgress(0.85);
                        }}
                        className="text-left min-w-0"
                      >
                        <p className="text-[11.5px] font-mono text-slate-500 tabular-nums">
                          Scene {String(idx + 1).padStart(2, '0')} ·{' '}
                          {scene.actualAudioDurationSec
                            ? `${scene.actualAudioDurationSec.toFixed(1)}s audio`
                            : `~${Math.round(scene.estimatedDurationSec)}s est.`}
                        </p>
                        <p className="text-[13.5px] font-semibold text-slate-100 truncate">
                          {scene.title}
                        </p>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {scene.audioBase64 && (
                          <button
                            onClick={() => playScenePreview(idx, false)}
                            className="rounded-md border border-slate-700/80 p-1.5 text-slate-200 hover:bg-slate-800"
                            title="Play scene voiceover"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          disabled={isBusy || generatingAllVoices}
                          onClick={() => handleSingleVoiceClick(scene.id)}
                          className="rounded-md border border-slate-700/80 px-2.5 py-1 text-[11.5px] text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isBusy ? 'Voicing...' : scene.audioBase64 ? 'Regen' : 'Voice'}
                        </button>
                      </div>
                    </div>
                    <p className="text-[12.5px] text-slate-400 leading-relaxed line-clamp-2">
                      {scene.narrationText}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
