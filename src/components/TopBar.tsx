import { Menu, Plus } from 'lucide-react';
import type { ActiveNavSection } from '../types/studio';

const SECTION_LABELS: Record<ActiveNavSection, string> = {
  dashboard: 'Dashboard',
  create: 'Create Video',
  projects: 'Projects',
  script: 'Script Studio',
  storyboard: 'Storyboard Editor',
  render: 'Preview & Export',
  jobs: 'Rendering Jobs',
  library: 'Video Library',
  usage: 'Usage & Billing',
  settings: 'Settings',
};

interface TopBarProps {
  activeSection: ActiveNavSection;
  activeProjectTitle?: string;
  onOpenMobileMenu: () => void;
  onQuickCreate: () => void;
}

export function TopBar({
  activeSection,
  activeProjectTitle,
  onOpenMobileMenu,
  onQuickCreate,
}: TopBarProps) {
  const showProjectCrumb =
    Boolean(activeProjectTitle) && ['script', 'storyboard', 'render'].includes(activeSection);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-6 border-b border-slate-800/80 bg-[#0B0F17]/92 backdrop-blur-md px-4 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="lg:hidden rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-display font-semibold text-slate-100 whitespace-nowrap shrink-0">
            {SECTION_LABELS[activeSection]}
          </span>
          {showProjectCrumb && (
            <>
              <span className="text-slate-600 shrink-0" aria-hidden="true">/</span>
              <span className="text-slate-400 truncate max-w-[200px] sm:max-w-[360px]">
                {activeProjectTitle}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onQuickCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Plus className="h-4 w-4 shrink-0" />
          New Video
        </button>
      </div>
    </header>
  );
}
