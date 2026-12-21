import { useMemo, useState } from 'react';
import { Search, Trash2, FileText, Layers, Film } from 'lucide-react';
import { formatDuration, formatUsd } from '../lib/cost';
import type { ContentCategory, ProjectStatus, VideoProject } from '../types/studio';

interface ProjectsViewProps {
  projects: VideoProject[];
  onOpenProject: (id: string, step: 'script' | 'storyboard' | 'render') => void;
  onDeleteProject: (id: string) => void;
  onQuickCreate: () => void;
}

export function ProjectsView({
  projects,
  onOpenProject,
  onDeleteProject,
  onQuickCreate,
}: ProjectsViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ContentCategory | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'All'>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.topic.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [projects, query, categoryFilter, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">Projects</h1>
          <p className="mt-1 text-sm text-slate-400">
            Project metadata and storyboards stay lightweight in your workspace; MP4 videos are generated on demand.
          </p>
        </div>
        <button
          onClick={onQuickCreate}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
        >
          New Project
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects by title or topic..."
            className="w-full rounded-lg border border-slate-800 bg-[#0F1522] pl-9 pr-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as ContentCategory | 'All')}
          className="rounded-lg border border-slate-800 bg-[#0F1522] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="All">All Categories</option>
          <option value="Artificial Intelligence">Artificial Intelligence</option>
          <option value="Java & Backend Engineering">Java & Backend Engineering</option>
          <option value="Cloud & DevOps">Cloud & DevOps</option>
          <option value="System Design">System Design</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | 'All')}
          className="rounded-lg border border-slate-800 bg-[#0F1522] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="All">All Statuses</option>
          <option value="Draft">Draft</option>
          <option value="Script Ready">Script Ready</option>
          <option value="Storyboard Ready">Storyboard Ready</option>
          <option value="Narrated">Narrated</option>
          <option value="Rendering">Rendering</option>
          <option value="Completed">Completed</option>
          <option value="Approved">Approved</option>
          <option value="Failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/80 bg-[#0F1522]">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-slate-800/80 text-[12px] text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Project</th>
              <th className="py-3 px-4 font-medium">Format</th>
              <th className="py-3 px-4 font-medium">Duration</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Est. Cost</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  No projects match your current filters.
                </td>
              </tr>
            ) : (
              filtered.map((project) => {
                const dur = project.scenes.length
                  ? project.scenes.reduce((acc, s) => acc + (s.actualAudioDurationSec ?? s.estimatedDurationSec), 0)
                  : project.targetDurationSec;
                return (
                  <tr key={project.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-4 max-w-xs">
                      <button
                        onClick={() => onOpenProject(project.id, project.scenes.length ? 'render' : 'script')}
                        className="font-semibold text-slate-100 hover:text-blue-300 text-left block truncate"
                      >
                        {project.title}
                      </button>
                      <p className="text-[12px] text-slate-500 truncate mt-0.5">
                        {project.category} · {project.difficulty}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {project.aspectRatio}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatDuration(dur)}
                    </td>
                    <td className="py-3.5 px-4 text-slate-200 whitespace-nowrap">
                      {project.status}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-300 text-right whitespace-nowrap">
                      {formatUsd(project.estimatedCostUsd)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => onOpenProject(project.id, 'script')}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          title="Script Studio"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onOpenProject(project.id, 'storyboard')}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          title="Storyboard"
                        >
                          <Layers className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onOpenProject(project.id, 'render')}
                          className="rounded-md p-1.5 text-blue-400 hover:bg-blue-600/20 hover:text-blue-300"
                          title="Preview & Export MP4"
                        >
                          <Film className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onDeleteProject(project.id)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                          title="Delete project"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
