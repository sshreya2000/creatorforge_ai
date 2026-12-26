import type { ServerStatus } from '../services/api';
import type { NarrationVoice, StudioSettings, VisualStyle } from '../types/studio';

interface SettingsViewProps {
  settings: StudioSettings;
  serverStatus: ServerStatus | null;
  onUpdateSettings: (next: StudioSettings) => void;
}

export function SettingsView({
  settings,
  serverStatus,
  onUpdateSettings,
}: SettingsViewProps) {
  const update = <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-100">Settings</h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure default generation behavior, subtitles, voiceover preferences, and Google Cloud deployment references.
        </p>
      </div>

      {/* Live backend provider diagnostics */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 space-y-4">
        <h2 className="font-display text-[15px] font-semibold text-slate-100">
          Connected Server Providers
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
          <div>
            <dt className="text-slate-500">AI Script & Storyboard</dt>
            <dd className="mt-0.5 text-slate-100 font-medium">
              {serverStatus?.aiProvider || 'Checking server...'} ({serverStatus?.aiModel || 'gemini-helium'})
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Voiceover Narration (TTS)</dt>
            <dd className="mt-0.5 text-slate-100 font-medium">
              {serverStatus?.ttsProvider || 'Checking server...'} ({serverStatus?.ttsModel || 'gemini-3.8-flash-lite-tts'})
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Video Rendering Engine</dt>
            <dd className="mt-0.5 text-slate-100 font-medium">
              Programmatic SVG (@resvg) + FFmpeg libx264/aac
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Storage Policy</dt>
            <dd className="mt-0.5 text-emerald-400 font-medium">
              Ephemeral Download Only (No permanent video storage)
            </dd>
          </div>
        </dl>
      </div>

      {/* Studio defaults */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 space-y-5">
        <h2 className="font-display text-[15px] font-semibold text-slate-100">
          Default Studio Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] text-slate-400 mb-1">Default Narration Voice</label>
            <select
              value={settings.defaultVoice}
              onChange={(e) => update('defaultVoice', e.target.value as NarrationVoice)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="Kore">Kore — Firm Technical Educator (Female)</option>
              <option value="Zephyr">Zephyr — Bright Explainer Voice (Female)</option>
              <option value="Aoede">Aoede — Breezy Engaging Host (Female)</option>
              <option value="Leda">Leda — Youthful Energetic Narrator (Female)</option>
              <option value="Sulafat">Sulafat — Warm Storytelling Guide (Female)</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] text-slate-400 mb-1">Default Visual Style</label>
            <select
              value={settings.defaultVisualStyle}
              onChange={(e) => update('defaultVisualStyle', e.target.value as VisualStyle)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="Modern Technical Explainer">Modern Technical Explainer</option>
              <option value="Blueprint Architecture">Blueprint Architecture</option>
              <option value="Code Walkthrough Focus">Code Walkthrough Focus</option>
              <option value="High-Contrast Editorial">High-Contrast Editorial</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] text-slate-400 mb-1">Subtitle Position</label>
            <select
              value={settings.defaultSubtitlePosition}
              onChange={(e) =>
                update('defaultSubtitlePosition', e.target.value as 'bottom' | 'center-lower')
              }
              className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="bottom">Bottom Safe Margin</option>
              <option value="center-lower">Lower Third (Reels/Shorts Safe)</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] text-slate-400 mb-1">Subtitle Font Scale</label>
            <input
              type="number"
              step={0.05}
              min={0.8}
              max={1.35}
              value={settings.defaultSubtitleFontScale}
              onChange={(e) => update('defaultSubtitleFontScale', Number(e.target.value) || 1)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 font-mono tabular-nums text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-[13px] text-slate-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.burnSubtitlesDefault}
              onChange={(e) => update('burnSubtitlesDefault', e.target.checked)}
              className="rounded border-slate-600 bg-[#0B0F17]"
            />
            Burn subtitles into MP4 by default
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.ambientMusicDefault}
              onChange={(e) => update('ambientMusicDefault', e.target.checked)}
              className="rounded border-slate-600 bg-[#0B0F17]"
            />
            Include subtle ambient bed by default
          </label>
        </div>
      </div>

      {/* Vertex AI / Cloud Run Deployment reference */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 space-y-3">
        <h2 className="font-display text-[15px] font-semibold text-slate-100">
          Deploying on Google Cloud with Vertex AI
        </h2>
        <p className="text-[13px] text-slate-400 leading-relaxed">
          When deployed to Cloud Run, CreatorForge AI switches automatically to Vertex AI using Application Default Credentials (no API key file required). Full deployment commands and least-privilege IAM instructions are included in <code className="font-mono text-slate-200">docs/GCP_DEPLOYMENT.md</code> and <code className="font-mono text-slate-200">Dockerfile</code>.
        </p>
        <pre className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4 text-[12px] font-mono text-slate-300 overflow-x-auto leading-relaxed">{`gcloud run deploy creatorforge-ai \\
  --source . \\
  --region us-central1 \\
  --memory 2Gi --cpu 2 \\
  --set-env-vars USE_VERTEX_AI=true,GOOGLE_CLOUD_PROJECT=$PROJECT_ID,GOOGLE_CLOUD_REGION=us-central1 \\
  --allow-unauthenticated`}</pre>
      </div>
    </div>
  );
}
