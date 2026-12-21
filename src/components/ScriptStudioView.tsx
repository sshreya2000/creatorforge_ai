import { useState } from 'react';
import { ArrowRight, Loader2, RefreshCw, Wand2 } from 'lucide-react';
import { estimateScriptGenerationCost, estimateStoryboardCost, formatDuration, formatUsd } from '../lib/cost';
import { requestGenerateScript } from '../services/api';
import type { VideoProject, VideoScript } from '../types/studio';

interface ScriptStudioViewProps {
  project: VideoProject | null;
  onUpdateProject: (updated: VideoProject) => void;
  onLogUsage: (entry: {
    projectId: string;
    projectTitle: string;
    operation: 'script';
    provider: string;
    units: number;
    unitLabel: string;
    estimatedCostUsd: number;
  }) => void;
  onGenerateStoryboard: (project: VideoProject) => void;
  onSelectProjectPrompt: () => void;
}

export function ScriptStudioView({
  project,
  onUpdateProject,
  onLogUsage,
  onGenerateStoryboard,
  onSelectProjectPrompt,
}: ScriptStudioViewProps) {
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!project) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-12 text-center">
        <p className="font-display text-lg font-semibold text-slate-100">No project selected</p>
        <p className="mt-1.5 text-sm text-slate-400">
          Choose an existing project or create a new one to draft and edit your educational script.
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

  const script = project.script;
  const est = estimateScriptGenerationCost(project.topic.length, project.targetDurationSec);
  const sbEst = script ? estimateStoryboardCost(script.fullText) : null;

  const runAiScript = async (
    action: 'generate' | 'regenerate' | 'rewrite' | 'shorten' | 'expand' | 'improve'
  ) => {
    setError(null);
    setLoadingAction(action);
    try {
      const result: VideoScript = await requestGenerateScript({
        title: project.title,
        topic: project.topic,
        customPrompt: project.customPrompt,
        category: project.category,
        targetAudience: project.targetAudience,
        difficulty: project.difficulty,
        language: project.language,
        videoType: project.videoType,
        targetDurationSec: project.targetDurationSec,
        action,
        existingScript: script?.fullText,
      });

      const tokens = result.tokenUsage.inputTokens + result.tokenUsage.outputTokens;
      const runCost =
        (result.tokenUsage.inputTokens / 1000) * 0.00015 +
        (result.tokenUsage.outputTokens / 1000) * 0.0006;

      onLogUsage({
        projectId: project.id,
        projectTitle: project.title,
        operation: 'script',
        provider: result.providerUsed === 'vertex-ai' ? 'Vertex AI / Gemini' : 'Gemini API (Server)',
        units: tokens,
        unitLabel: 'tokens',
        estimatedCostUsd: Number(runCost.toFixed(5)),
      });

      onUpdateProject({
        ...project,
        script: result,
        status: 'Script Ready',
        updatedAt: new Date().toISOString(),
        estimatedCostUsd: Number((project.estimatedCostUsd + runCost).toFixed(5)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate script.');
    } finally {
      setLoadingAction(null);
    }
  };

  const updateFullText = (text: string) => {
    if (!script) return;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    onUpdateProject({
      ...project,
      script: {
        ...script,
        fullText: text,
        estimatedTotalSec: Math.max(15, Math.round((words / 145) * 60)),
      },
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[12px] text-slate-400">
            {project.category} · {project.difficulty} · {project.videoType} · {project.aspectRatio}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-100">{project.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={Boolean(loadingAction)}
            onClick={() => runAiScript(script ? 'regenerate' : 'generate')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3.5 py-2 text-[13px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {loadingAction === 'generate' || loadingAction === 'regenerate' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {script ? 'Regenerate' : 'Generate Script'}
          </button>
          {script && (
            <button
              onClick={() => onGenerateStoryboard(project)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-500 transition-colors"
            >
              Generate Storyboard
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Topic box */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-4 text-[13.5px] text-slate-300">
        <span className="text-slate-500 font-medium">Topic: </span>
        {project.topic}
        {project.customPrompt && (
          <p className="mt-1.5 text-[12.5px] text-slate-400">
            <span className="text-slate-500 font-medium">Guidance: </span>
            {project.customPrompt}
          </p>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!script ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-10 text-center">
          <Wand2 className="h-7 w-7 text-blue-400 mx-auto" />
          <h2 className="mt-3 font-display text-lg font-semibold text-slate-100">
            Ready to draft the educational script
          </h2>
          <p className="mt-1.5 text-sm text-slate-400 max-w-lg mx-auto">
            Generates an opening hook, step-by-step technical explanation, realistic Spring Boot or AI examples, conclusion, and spoken-friendly call to action.
          </p>
          <p className="mt-3 font-mono text-xs text-slate-500 tabular-nums">
            Estimated AI cost before run: {formatUsd(est.estimatedCostUsd)} (~{est.inputTokens + est.outputTokens} tokens)
          </p>
          <button
            disabled={Boolean(loadingAction)}
            onClick={() => runAiScript('generate')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {loadingAction ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {loadingAction ? 'Writing script...' : 'Generate Script'}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Revision controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['rewrite', 'shorten', 'expand', 'improve'] as const).map((act) => (
                <button
                  key={act}
                  disabled={Boolean(loadingAction)}
                  onClick={() => runAiScript(act)}
                  className="rounded-lg border border-slate-800 bg-[#0F1522] px-3 py-1.5 text-[12.5px] font-medium text-slate-300 hover:border-blue-500/60 hover:text-white disabled:opacity-50 transition-colors capitalize"
                >
                  {loadingAction === act ? 'Working...' : act === 'improve' ? 'Improve Explanation' : act}
                </button>
              ))}
            </div>
            <div className="text-[12px] text-slate-400 font-mono tabular-nums">
              {formatDuration(script.estimatedTotalSec)} est. ·{' '}
              {(script.tokenUsage.inputTokens + script.tokenUsage.outputTokens).toLocaleString()} tok ·{' '}
              {script.providerUsed === 'vertex-ai' ? 'Vertex AI' : 'Gemini API'}
            </div>
          </div>

          {/* Editable full narration script */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800/80">
              <span className="text-[13px] font-medium text-slate-200">
                Full Spoken Narration (Editable)
              </span>
              {sbEst && (
                <span className="text-[11.5px] font-mono text-slate-500 tabular-nums">
                  Next step storyboard est.: {formatUsd(sbEst.estimatedCostUsd)}
                </span>
              )}
            </div>
            <textarea
              value={script.fullText}
              onChange={(e) => updateFullText(e.target.value)}
              rows={11}
              className="w-full bg-[#0B0F17] px-5 py-4 text-[14.5px] leading-relaxed text-slate-100 focus:outline-none resize-y"
            />
          </div>

          {/* Structured section breakdown */}
          {script.sections.length > 0 && (
            <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] divide-y divide-slate-800/70">
              <div className="px-5 py-3 text-[13px] font-medium text-slate-200">
                Structured Sections & Visual Hints
              </div>
              {script.sections.map((sec, idx) => (
                <div key={sec.id} className="px-5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-slate-100">
                      {String(idx + 1).padStart(2, '0')}. {sec.heading}
                    </h3>
                    <span className="font-mono text-[12px] text-slate-500 tabular-nums">
                      ~{sec.durationSec}s
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] text-slate-300 leading-relaxed">{sec.narration}</p>
                  <p className="mt-1.5 text-[12px] text-blue-300/90">Visual cue: {sec.visualHint}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
