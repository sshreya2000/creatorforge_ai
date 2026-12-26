import type { StudioSettings, UsageRecord, VideoProject } from '../types/studio';
import { DEFAULT_SETTINGS, SAMPLE_PROJECTS, SAMPLE_USAGE_RECORDS } from '../data/samples';

const PROJECTS_KEY = 'creatorforge.projects.v1';
const USAGE_KEY = 'creatorforge.usage.v1';
const SETTINGS_KEY = 'creatorforge.settings.v1';

// Strip transient media blobs (audio, scene images, presenter image) before writing to localStorage
// so localStorage stays tiny & fast; images are persisted in IndexedDB instead.
function stripTransientMedia(project: VideoProject): VideoProject {
  return {
    ...project,
    presenter: project.presenter
      ? {
          ...project.presenter,
          referenceImageBase64: undefined,
          referenceImageMimeType: undefined,
        }
      : undefined,
    scenes: project.scenes.map((scene) => ({
      ...scene,
      audioBase64: undefined,
      audioMimeType: undefined,
      audioGeneratedAt: undefined,
      sceneImageBase64: undefined,
      sceneImageMimeType: undefined,
    })),
  };
}

export function loadProjects(): VideoProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return SAMPLE_PROJECTS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return SAMPLE_PROJECTS;
    return parsed as VideoProject[];
  } catch {
    return SAMPLE_PROJECTS;
  }
}

export function saveProjects(projects: VideoProject[]): void {
  try {
    const lightweight = projects.map(stripTransientMedia);
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(lightweight));
  } catch {
    // Gracefully ignore storage quota issues
  }
}

export function loadUsageRecords(): UsageRecord[] {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    if (!raw) return SAMPLE_USAGE_RECORDS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UsageRecord[]) : SAMPLE_USAGE_RECORDS;
  } catch {
    return SAMPLE_USAGE_RECORDS;
  }
}

export function saveUsageRecords(records: UsageRecord[]): void {
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(records.slice(0, 200)));
  } catch {
    // Ignore storage errors
  }
}

export function loadSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StudioSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: StudioSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
