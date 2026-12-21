import { ArrowRight, Plus, Film, FileText, Layers } from 'lucide-react';
import { formatDuration, formatUsd } from '../lib/cost';
import type { ServerStatus } from '../services/api';
import type { RenderJob, UsageRecord, VideoProject } from '../types/studio';

interface DashboardViewProps {
  projects: VideoProject[];
  renderJobs: RenderJob[];
  usageRecords: UsageRecord[];
  budgetUsd: number;
  serverStatus: ServerStatus | null;
  onQuickCreate: () => void;
  onOpenProject: (projectId: string, step: 'script' | 'storyboard' | 'render') => void;
  onNavigate: (section: 'projects' | 'jobs' | 'usage' | 'settings') => void;
}

export function DashboardView({
  projects,
  renderJobs,
  usageRecords,
  budgetUsd,
  serverStatus,
  onQuickCreate,
  onOpenProject,
  onNavigate,
}: DashboardViewProps) {
  const draftCount = projects.filter((p) => p.status === 'Draft').length;
  const readyCount = projects.filter((p) =>
    ['Completed', 'Approved', 'Storyboard Ready', 'Narrated'].includes(p.status)
  ).length;
  const activeJobs = renderJobs.filter((j) =>
    ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(j.status)
  ).length;
  const failedJobs = renderJobs.filter((j) => j.status === 'failed').length;
  const totalEstimatedSpend = usageRecords.reduce((acc, r) => acc + r.estimatedCostUsd, 0);
  const totalTokens = usageRecords
    .filter((r) => r.unitLabel === 'tokens')
    .reduce((acc, r) => acc + r.units, 0);
  const budgetPct = Math.min(100, (totalEstimatedSpend / Math.max(1, budgetUsd)) * 100);
  const tempMb = ((serverStatus?.tempStorage.totalBytes ?? 0) / (1024 * 1024)).toFixed(1);

  return (
    <div className="space-y-8">
      {/* Studio header block */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100 text-balance">
            Generate technical videos on demand
          </h1>
          <p className="mt-2 text-[14.5px] leading-relaxed text-slate-400">
            Turn AI and Spring Boot topics into scripted, storyboarded, voiced, and animated H.264 MP4 files. Downloads include synchronized AI narration and subtitles with zero permanent video storage.
          </p>
        </div>
        <button
          onClick={onQuickCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Create Video Project
        </button>
      </div>

      {/* Primary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-800/80 rounded-xl bg-[#0F1522] divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80">
        <div className="p-5">
          <p className="text-[12.5px] text-slate-400">Total Projects</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {projects.length}
          </p>
          <p className="mt-1 text-[12px] text-slate-500">
            {draftCount} drafts · {readyCount} ready
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12.5px] text-slate-400">Render Queue</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {activeJobs}
          </p>
          <p className="mt-1 text-[12px] text-slate-500">
            {failedJobs} failed · {renderJobs.filter((j) => j.status === 'completed').length} ready to download
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12.5px] text-slate-400">Estimated Monthly Spend</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {formatUsd(totalEstimatedSpend)}
          </p>
          <p className="mt-1 text-[12px] text-slate-500 tabular-nums">
            {totalTokens.toLocaleString()} AI tokens · of ${budgetUsd} credit
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12.5px] text-slate-400">Temporary Disk Footprint</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {tempMb} MB
          </p>
          <p className="mt-1 text-[12px] text-slate-500">
            {serverStatus?.tempStorage.activeFiles ?? 0} ephemeral MP4 files
          </p>
        </div>
      </div>

      {/* Main 2-column workspace summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Recent projects table */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800/80 bg-[#0F1522] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
            <h2 className="font-display text-[15px] font-semibold text-slate-100">
              Recent Video Projects
            </h2>
            <button
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {projects.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-300">No projects yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Create your first technical explainer video to generate a script, voiceover, and MP4.
              </p>
              <button
                onClick={onQuickCreate}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                Create First Video
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {projects.slice(0, 5).map((project) => {
                const dur = project.scenes.length
                  ? project.scenes.reduce((acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec), 0)
                  : project.targetDurationSec;
                const nextStep: 'script' | 'storyboard' | 'render' = project.scenes.length
                  ? 'render'
                  : project.script
                    ? 'storyboard'
                    : 'script';

                return (
                  <div
                    key={project.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <button
                        onClick={() => onOpenProject(project.id, nextStep)}
                        className="text-left text-[14px] font-semibold text-slate-100 hover:text-blue-300 transition-colors truncate block max-w-full"
                      >
                        {project.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-400">
                        <span>{project.category}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono tabular-nums">{project.aspectRatio}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono tabular-nums">{formatDuration(dur)}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-300">{project.status}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onOpenProject(project.id, 'script')}
                        title="Open Script Studio"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 px-2.5 py-1.5 text-[12px] text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Script
                      </button>
                      <button
                        onClick={() => onOpenProject(project.id, 'storyboard')}
                        title="Open Storyboard"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 px-2.5 py-1.5 text-[12px] text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Scenes
                      </button>
                      <button
                        onClick={() => onOpenProject(project.id, 'render')}
                        title="Preview and Export MP4"
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600/15 px-2.5 py-1.5 text-[12px] font-medium text-blue-300 hover:bg-blue-600/25 transition-colors whitespace-nowrap"
                      >
                        <Film className="h-3.5 w-3.5" />
                        Export
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Cost & Runtime Panel */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[15px] font-semibold text-slate-100">
                Credit Guardrail
              </h2>
              <button
                onClick={() => onNavigate('usage')}
                className="text-[12px] text-blue-400 hover:text-blue-300"
              >
                Details
              </button>
            </div>
            <p className="mt-3 font-mono text-xl font-semibold text-slate-100 tabular-nums">
              {formatUsd(totalEstimatedSpend)}
              <span className="ml-1.5 text-xs font-normal text-slate-500">
                / ${budgetUsd.toFixed(0)} est. cap
              </span>
            </p>
            <div className="mt-3 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-500 transition-all"
                style={{ width: `${Math.max(budgetPct, 1)}%` }}
              />
            </div>
            <p className="mt-3 text-[12px] text-slate-400 leading-relaxed">
              Estimates use programmatic animation instead of paid video generation to protect your $100 Google Cloud credits. Always verify actual billing in Cloud Console.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[15px] font-semibold text-slate-100">
                Active Pipeline
              </h2>
              <button
                onClick={() => onNavigate('settings')}
                className="text-[12px] text-blue-400 hover:text-blue-300"
              >
                Configure
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Reasoning & Script</dt>
                <dd className="text-slate-200 font-medium text-right truncate">
                  {serverStatus?.aiProvider || 'Checking...'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Voiceover TTS</dt>
                <dd className="text-slate-200 font-medium text-right truncate">
                  {serverStatus?.ttsProvider || 'Checking...'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Video Engine</dt>
                <dd className="text-slate-200 font-medium text-right">
                  SVG + FFmpeg H.264
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Storage Policy</dt>
                <dd className="text-emerald-400 font-medium text-right">
                  Download Only
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
