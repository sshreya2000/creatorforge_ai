import { useMemo, useState } from 'react';
import { Download, Film, Search, Trash2 } from 'lucide-react';
import { formatDuration } from '../lib/cost';
import { triggerFileDownload } from '../services/api';
import type { RenderJob, VideoProject } from '../types/studio';

interface LibraryViewProps {
  projects: VideoProject[];
  renderJobs: RenderJob[];
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
}

export function LibraryView({
  projects,
  renderJobs,
  onOpenProject,
  onDeleteProject,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) =>
      !q
        ? true
        : p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.topic.toLowerCase().includes(q)
    );
  }, [projects, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">Video Library</h1>
          <p className="mt-1 text-sm text-slate-400">
            Zero permanent video storage enabled. Re-generate any project on demand to download a fresh H.264 MP4 with voiceover.
          </p>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search library..."
          className="w-full rounded-lg border border-slate-800 bg-[#0F1522] pl-9 pr-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filtered.map((project) => {
          const readyJob = renderJobs.find(
            (j) => j.projectId === project.id && j.status === 'completed' && j.downloadUrl
          );
          const dur = project.scenes.length
            ? project.scenes.reduce((acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec), 0)
            : project.targetDurationSec;

          return (
            <div
              key={project.id}
              className="flex flex-col rounded-xl border border-slate-800/80 bg-[#0F1522] overflow-hidden"
            >
              {/* Clean typographic technical cover card */}
              <div className="relative aspect-video bg-[#0A101D] border-b border-slate-800/80 p-5 flex flex-col justify-between">
                <p className="font-mono text-[11px] text-blue-400 tracking-wide">
                  {project.category} · {project.aspectRatio}
                </p>
                <div>
                  <h3 className="font-display text-[17px] font-bold text-slate-100 leading-snug line-clamp-2">
                    {project.title}
                  </h3>
                  <p className="mt-1 font-mono text-[11.5px] text-slate-500 tabular-nums">
                    {formatDuration(dur)} · {project.scenes.length} scenes · {readyJob ? 'Temp MP4 ready' : 'Generate on demand'}
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-center justify-between gap-2 mt-auto">
                <div className="text-[12px] text-slate-400">
                  {project.status}
                  {project.exportCount > 0 ? ` · exported ${project.exportCount}×` : ''}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {readyJob?.downloadUrl ? (
                    <button
                      onClick={() => triggerFileDownload(`${readyJob.downloadUrl}?dl=1`)}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-blue-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  ) : (
                    <button
                      onClick={() => onOpenProject(project.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600/15 px-2.5 py-1.5 text-[12px] font-medium text-blue-300 hover:bg-blue-600/25"
                    >
                      <Film className="h-3.5 w-3.5" />
                      Generate
                    </button>
                  )}
                  <button
                    onClick={() => onDeleteProject(project.id)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                    title="Delete project"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
