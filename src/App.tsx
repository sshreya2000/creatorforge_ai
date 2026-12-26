import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { CreateWizardView } from './components/CreateWizardView';
import { ProjectsView } from './components/ProjectsView';
import { ScriptStudioView } from './components/ScriptStudioView';
import { StoryboardView } from './components/StoryboardView';
import { RenderPreviewView } from './components/RenderPreviewView';
import { RenderJobsView } from './components/RenderJobsView';
import { LibraryView } from './components/LibraryView';
import { UsageBillingView } from './components/UsageBillingView';
import { SettingsView } from './components/SettingsView';
import {
  deleteProjectSceneImages,
  loadAllSceneImages,
  loadPresenterMedia,
  savePresenterMedia,
  saveSceneImageMedia,
} from './lib/mediaDb';
import {
  loadProjects,
  loadSettings,
  loadUsageRecords,
  saveProjects,
  saveSettings,
  saveUsageRecords,
} from './lib/storage';
import {
  fetchRenderJobs,
  fetchServerStatus,
  requestDeleteRenderJob,
  type ServerStatus,
} from './services/api';
import type {
  ActiveNavSection,
  RenderJob,
  StudioSettings,
  UsageRecord,
  VideoProject,
} from './types/studio';

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveNavSection>('dashboard');
  const [projects, setProjects] = useState<VideoProject[]>(() => loadProjects());
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => loadProjects()[0]?.id ?? null
  );
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>(() => loadUsageRecords());
  const [settings, setSettings] = useState<StudioSettings>(() => loadSettings());
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [autoStoryboardTrigger, setAutoStoryboardTrigger] = useState(false);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null;

  // Persist lightweight metadata (zero audio/video blobs stored)
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveUsageRecords(usageRecords);
  }, [usageRecords]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const refreshServer = useCallback(async () => {
    try {
      const [status, jobs] = await Promise.all([fetchServerStatus(), fetchRenderJobs()]);
      setServerStatus(status);
      setRenderJobs(jobs);

      // Sync project statuses when background render completes or fails
      setProjects((prev) =>
        prev.map((proj) => {
          const match = jobs.find((j) => j.projectId === proj.id);
          if (!match) return proj;
          if (match.status === 'completed' && proj.status === 'Rendering') {
            return { ...proj, status: 'Completed', updatedAt: new Date().toISOString() };
          }
          if (match.status === 'failed' && proj.status === 'Rendering') {
            return { ...proj, status: 'Failed', updatedAt: new Date().toISOString() };
          }
          return proj;
        })
      );
    } catch {
      // Transient fetch errors ignored gracefully
    }
  }, []);

  // Load initial backend status and job list once
  useEffect(() => {
    void refreshServer();
  }, [refreshServer]);

  // Hydrate presenter reference and scene images from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadPresenterMedia(), loadAllSceneImages()])
      .then(([savedPresenter, sceneImgMap]) => {
        if (cancelled) return;
        setProjects((prev) =>
          prev.map((proj) => ({
            ...proj,
            presenter: proj.presenter?.referenceImageBase64
              ? proj.presenter
              : savedPresenter || proj.presenter,
            scenes: proj.scenes.map((sc) => {
              const stored = sceneImgMap[`${proj.id}:${sc.id}`];
              if (!stored || sc.sceneImageBase64) return sc;
              return {
                ...sc,
                sceneImageBase64: stored.base64,
                sceneImageMimeType: stored.mimeType,
                sceneImageGeneratedAt: stored.generatedAt || sc.sceneImageGeneratedAt,
              };
            }),
          }))
        );
      })
      .catch(() => {
        // Ignore IndexedDB errors gracefully
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeRenderCount = renderJobs.filter((j) =>
    ['queued', 'rendering_frames', 'mixing_audio', 'burning_subtitles'].includes(j.status)
  ).length;

  // Poll render progress only while an active job is running
  useEffect(() => {
    if (activeRenderCount === 0) return;
    const timer = window.setInterval(() => {
      void refreshServer();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeRenderCount, refreshServer]);

  const handleUpdateProject = useCallback((updated: VideoProject) => {
    if (updated.presenter?.referenceImageBase64) {
      void savePresenterMedia(updated.presenter);
    }
    for (const sc of updated.scenes) {
      if (sc.sceneImageBase64) {
        void saveSceneImageMedia(
          updated.id,
          sc.id,
          sc.sceneImageBase64,
          sc.sceneImageMimeType || 'image/png',
          sc.sceneImageGeneratedAt
        );
      }
    }
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const handleCreateProject = useCallback((project: VideoProject, autoOpenScript: boolean) => {
    setProjects((prev) => [project, ...prev]);
    setSelectedProjectId(project.id);
    setActiveSection(autoOpenScript ? 'script' : 'projects');
  }, []);

  const handleDeleteProject = useCallback(
    (id: string) => {
      void deleteProjectSceneImages(id);
      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (selectedProjectId === id) {
          setSelectedProjectId(next[0]?.id ?? null);
        }
        return next;
      });
    },
    [selectedProjectId]
  );

  const handleOpenProject = useCallback(
    (id: string, step: 'script' | 'storyboard' | 'render') => {
      setSelectedProjectId(id);
      setActiveSection(step);
    },
    []
  );

  const handleLogUsage = useCallback(
    (entry: Omit<UsageRecord, 'id' | 'timestamp' | 'isActualBilled'>) => {
      setUsageRecords((prev) => [
        {
          ...entry,
          id: `use-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          isActualBilled: false,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    []
  );

  const handleJobCreated = useCallback((job: RenderJob) => {
    setRenderJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
  }, []);

  const handleJobDeleted = useCallback(async (jobId: string) => {
    try {
      await requestDeleteRenderJob(jobId);
    } catch {
      // Ignore already-deleted job
    }
    setRenderJobs((prev) => prev.filter((j) => j.id !== jobId));
    void refreshServer();
  }, [refreshServer]);

  return (
    <div className="min-h-screen flex bg-[#0B0F17] text-[#E6ECF5]">
      <Sidebar
        active={activeSection}
        onSelect={setActiveSection}
        activeRenderCount={activeRenderCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          activeProjectTitle={selectedProject?.title}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onQuickCreate={() => setActiveSection('create')}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
              projects={projects}
              renderJobs={renderJobs}
              usageRecords={usageRecords}
              budgetUsd={settings.monthlyBudgetUsd}
              serverStatus={serverStatus}
              onQuickCreate={() => setActiveSection('create')}
              onOpenProject={handleOpenProject}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'create' && (
            <CreateWizardView
              settings={settings}
              onCreateProject={handleCreateProject}
              onCancel={() => setActiveSection('dashboard')}
            />
          )}

          {activeSection === 'projects' && (
            <ProjectsView
              projects={projects}
              onOpenProject={handleOpenProject}
              onDeleteProject={handleDeleteProject}
              onQuickCreate={() => setActiveSection('create')}
            />
          )}

          {activeSection === 'script' && (
            <ScriptStudioView
              project={selectedProject}
              onUpdateProject={handleUpdateProject}
              onLogUsage={handleLogUsage}
              onGenerateStoryboard={(proj) => {
                setSelectedProjectId(proj.id);
                setAutoStoryboardTrigger(true);
                setActiveSection('storyboard');
              }}
              onSelectProjectPrompt={() => setActiveSection('projects')}
            />
          )}

          {activeSection === 'storyboard' && (
            <StoryboardView
              project={selectedProject}
              autoTrigger={autoStoryboardTrigger}
              onAutoTriggerConsumed={() => setAutoStoryboardTrigger(false)}
              onUpdateProject={handleUpdateProject}
              onLogUsage={handleLogUsage}
              onProceedToRender={() => setActiveSection('render')}
              onSelectProjectPrompt={() => setActiveSection('projects')}
            />
          )}

          {activeSection === 'render' && (
            <RenderPreviewView
              project={selectedProject}
              settings={settings}
              renderJobs={renderJobs}
              onUpdateProject={handleUpdateProject}
              onJobCreated={handleJobCreated}
              onJobDeleted={(id) => {
                setRenderJobs((prev) => prev.filter((j) => j.id !== id));
                void refreshServer();
              }}
              onLogUsage={handleLogUsage}
              onGoToStoryboard={() => setActiveSection('storyboard')}
            />
          )}

          {activeSection === 'jobs' && (
            <RenderJobsView
              jobs={renderJobs}
              onRefresh={refreshServer}
              onDeleteJob={handleJobDeleted}
              onOpenProject={(id) => handleOpenProject(id, 'render')}
            />
          )}

          {activeSection === 'library' && (
            <LibraryView
              projects={projects}
              renderJobs={renderJobs}
              onOpenProject={(id) => handleOpenProject(id, 'render')}
              onDeleteProject={handleDeleteProject}
            />
          )}

          {activeSection === 'usage' && (
            <UsageBillingView
              records={usageRecords}
              budgetUsd={settings.monthlyBudgetUsd}
              onUpdateBudget={(usd) => setSettings((s) => ({ ...s, monthlyBudgetUsd: usd }))}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={settings}
              serverStatus={serverStatus}
              onUpdateSettings={setSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}
