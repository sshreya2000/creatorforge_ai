import {
  LayoutDashboard,
  PlusCircle,
  FolderKanban,
  FileText,
  Layers,
  Film,
  Cpu,
  Library,
  BarChart3,
  Settings,
  X,
} from 'lucide-react';
import type { ActiveNavSection } from '../types/studio';

interface SidebarProps {
  active: ActiveNavSection;
  onSelect: (section: ActiveNavSection) => void;
  activeRenderCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveNavSection; label: string; icon: typeof LayoutDashboard; group: 'studio' | 'manage' }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'studio' },
  { id: 'create', label: 'Create Video', icon: PlusCircle, group: 'studio' },
  { id: 'projects', label: 'Projects', icon: FolderKanban, group: 'studio' },
  { id: 'script', label: 'Script Studio', icon: FileText, group: 'studio' },
  { id: 'storyboard', label: 'Storyboard', icon: Layers, group: 'studio' },
  { id: 'render', label: 'Preview & Export', icon: Film, group: 'studio' },
  { id: 'jobs', label: 'Rendering Jobs', icon: Cpu, group: 'manage' },
  { id: 'library', label: 'Video Library', icon: Library, group: 'manage' },
  { id: 'usage', label: 'Usage & Billing', icon: BarChart3, group: 'manage' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'manage' },
];

export function Sidebar({
  active,
  onSelect,
  activeRenderCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const studioItems = NAV_ITEMS.filter((i) => i.group === 'studio');
  const manageItems = NAV_ITEMS.filter((i) => i.group === 'manage');

  const navContent = (
    <div className="flex h-full flex-col bg-[#0E131E] border-r border-slate-800/80">
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-800/70">
        <button
          onClick={() => {
            onSelect('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white font-display font-bold text-sm">
            C
          </span>
          <span className="font-display text-[15px] font-bold tracking-tight text-slate-100 whitespace-nowrap">
            CreatorForge AI
          </span>
        </button>
        <button
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div>
          <p className="px-3 mb-2 text-[11px] font-medium text-slate-500">
            Production
          </p>
          <ul className="space-y-0.5">
            {studioItems.map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <li key={item.id}>
                  <button
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-blue-600/15 text-blue-300'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <p className="px-3 mb-2 text-[11px] font-medium text-slate-500">
            Operations
          </p>
          <ul className="space-y-0.5">
            {manageItems.map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <li key={item.id}>
                  <button
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-blue-600/15 text-blue-300'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'jobs' && activeRenderCount > 0 && (
                      <span className="font-mono tabular-nums text-[11px] text-blue-300">
                        {activeRenderCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="border-t border-slate-800/70 px-4 py-3.5 text-[12px] text-slate-400">
        <p className="font-medium text-slate-300">Ephemeral export mode</p>
        <p className="mt-0.5 text-slate-500 leading-snug">
          Videos render on demand for MP4 download with zero permanent storage.
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={onCloseMobile} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
