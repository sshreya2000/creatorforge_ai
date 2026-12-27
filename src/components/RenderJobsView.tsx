import { useState } from 'react';
import { Download, Loader2, RefreshCw, Trash2, Volume2 } from 'lucide-react';
import { formatDuration, formatUsd } from '../lib/cost';
import { verifyAndDownloadFile } from '../services/api';
import type { RenderJob } from '../types/studio';

interface RenderJobsViewProps {
  jobs: RenderJob[];
  onRefresh: () => void;
  onDeleteJob: (jobId: string) => void;
  onOpenProject: (projectId: string) => void;
}

export function RenderJobsView({
  jobs,
  onRefresh,
  onDeleteJob,
  onOpenProject,
}: RenderJobsViewProps) {
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleDownload = async (url: string) => {
    setDownloadError(null);
    try {
      await verifyAndDownloadFile(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">Rendering Jobs</h1>
          <p className="mt-1 text-sm text-slate-400">
            Track asynchronous FFmpeg H.264 MP4 renders. Completed files remain temporarily for download and auto-expire.
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-3.5 py-2 text-[13px] text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {downloadError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {downloadError}
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-100">No rendering jobs yet</p>
          <p className="mt-1 text-sm text-slate-400">
            Open any project in Preview & Export and click Render MP4 Video to start generating a downloadable video.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] divide-y divide-slate-800/70">
          {jobs.map((job) => {
            const isRunning = ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(job.status);
            return (
              <div key={job.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      onClick={() => onOpenProject(job.projectId)}
                      className="text-left text-[15px] font-semibold text-slate-100 hover:text-blue-300 truncate block"
                    >
                      {job.projectTitle}
                    </button>
                    <p className="mt-0.5 text-[12px] text-slate-400 font-mono tabular-nums">
                      {job.width}×{job.height} · {formatDuration(job.totalDurationSec)} · est. {formatUsd(job.estimatedCostUsd)}
                      {job.outputSizeBytes ? ` · ${(job.outputSizeBytes / (1024 * 1024)).toFixed(2)} MB` : ''}
                      {job.downloadedCount > 0 ? ` · downloaded ${job.downloadedCount}×` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isRunning && (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-mono text-blue-300 tabular-nums">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {job.progress}%
                      </span>
                    )}
                    {job.status === 'completed' && job.downloadUrl && (
                      <>
                        <button
                          onClick={() => void handleDownload(`${job.downloadUrl}?dl=1`)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-blue-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          MP4
                        </button>
                        <button
                          onClick={() => void handleDownload(`/api/render/jobs/${job.id}/audio?dl=1`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2.5 py-1.5 text-[12px] text-slate-200 hover:bg-slate-800"
                          title="Download mixed voiceover WAV"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          WAV
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => onDeleteJob(job.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                      title="Delete temporary file and job"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {isRunning && (
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-500 transition-all duration-300"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                )}

                <p className={`text-[12.5px] ${job.status === 'failed' ? 'text-red-300' : 'text-slate-400'}`}>
                  {job.error || job.stageMessage}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
