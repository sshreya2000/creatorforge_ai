import React, { useState } from 'react';
import { estimateNarrationCost, estimateRenderCost, estimateScriptGenerationCost, formatUsd } from '../lib/cost';
import type {
  AspectRatio,
  ContentCategory,
  Difficulty,
  NarrationVoice,
  StudioSettings,
  VideoProject,
  VideoType,
  VisualStyle,
} from '../types/studio';

interface CreateWizardViewProps {
  settings: StudioSettings;
  onCreateProject: (project: VideoProject, autoGenerateScript: boolean) => void;
  onCancel: () => void;
}

const QUICK_TOPICS = [
  {
    title: 'Java Virtual Threads in Spring Boot',
    topic: 'Explain Java Virtual Threads with a practical Spring Boot 3.2 example and thread pinning caveats.',
    category: 'Java & Backend Engineering' as ContentCategory,
  },
  {
    title: 'Redis Cache Stampede Prevention',
    topic: 'Explain how Redis cache stampede works in Spring Boot applications and how to fix it with mutex locks and TTL jitter.',
    category: 'Java & Backend Engineering' as ContentCategory,
  },
  {
    title: 'RAG Architecture with Vertex AI',
    topic: 'Explain Retrieval Augmented Generation (RAG) architecture on Google Cloud using embeddings, Vector Search, and Gemini.',
    category: 'Artificial Intelligence' as ContentCategory,
  },
  {
    title: 'Model Context Protocol (MCP) Basics',
    topic: 'Explain how MCP connects AI agents to databases, APIs, and developer tools safely.',
    category: 'Artificial Intelligence' as ContentCategory,
  },
];

export function CreateWizardView({
  settings,
  onCreateProject,
  onCancel,
}: CreateWizardViewProps) {
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [category, setCategory] = useState<ContentCategory>('Artificial Intelligence');
  const [targetAudience, setTargetAudience] = useState('Software engineers and cloud developers');
  const [difficulty, setDifficulty] = useState<Difficulty>('Intermediate');
  const [language, setLanguage] = useState(settings.defaultLanguage);
  const [videoType, setVideoType] = useState<VideoType>('YouTube Short');
  const [targetDurationSec, setTargetDurationSec] = useState(55);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [visualStyle, setVisualStyle] = useState<VisualStyle>(settings.defaultVisualStyle);
  const [narrationVoice, setNarrationVoice] = useState<NarrationVoice>(settings.defaultVoice);
  const [narrationStyle, setNarrationStyle] = useState(settings.defaultVoiceStyle);
  const [targetPlatform, setTargetPlatform] = useState<'YouTube' | 'Instagram' | 'Cross-Platform'>('YouTube');
  const [formError, setFormError] = useState<string | null>(null);

  const handleVideoTypeChange = (type: VideoType) => {
    setVideoType(type);
    if (type === 'YouTube Long Video') {
      setTargetDurationSec(300);
      setAspectRatio('16:9');
      setTargetPlatform('YouTube');
    } else if (type === 'YouTube Short') {
      setTargetDurationSec(55);
      setAspectRatio('9:16');
      setTargetPlatform('YouTube');
    } else {
      setTargetDurationSec(45);
      setAspectRatio('9:16');
      setTargetPlatform('Instagram');
    }
  };

  const scriptEst = estimateScriptGenerationCost((topic + customPrompt).length, targetDurationSec);
  const estChars = Math.round((targetDurationSec / 60) * 860);
  const ttsEst = estimateNarrationCost(estChars);
  const renderEst = estimateRenderCost(targetDurationSec, aspectRatio);
  const totalEstUsd = scriptEst.estimatedCostUsd + ttsEst.estimatedCostUsd + renderEst.estimatedCostUsd;

  const submitProject = (autoGenerate: boolean) => {
    setFormError(null);
    const trimmedTopic = topic.trim();
    const trimmedTitle = title.trim() || trimmedTopic.slice(0, 60);
    if (trimmedTopic.length < 6) {
      setFormError('Enter a clear topic (at least 6 characters) before creating the project.');
      return;
    }

    const now = new Date().toISOString();
    const project: VideoProject = {
      id: `proj-${Date.now()}`,
      title: trimmedTitle,
      topic: trimmedTopic,
      customPrompt: customPrompt.trim() || undefined,
      category,
      targetAudience: targetAudience.trim() || 'Developers',
      difficulty,
      language,
      videoType,
      targetDurationSec,
      aspectRatio,
      visualStyle,
      narrationVoice,
      narrationStyle,
      targetPlatform,
      status: 'Draft',
      scenes: [],
      createdAt: now,
      updatedAt: now,
      estimatedCostUsd: totalEstUsd,
      exportCount: 0,
    };
    onCreateProject(project, autoGenerate);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitProject(true);
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-100">Create Video Project</h1>
        <p className="mt-1 text-sm text-slate-400">
          Describe your technical topic once. CreatorForge AI scripts, storyboards, narrates, and renders a downloadable H.264 MP4 with voiceover.
        </p>
      </div>

      {/* Starter topic templates */}
      <div className="flex flex-wrap gap-2">
        {QUICK_TOPICS.map((preset) => (
          <button
            key={preset.title}
            type="button"
            onClick={() => {
              setTitle(preset.title);
              setTopic(preset.topic);
              setCategory(preset.category);
            }}
            className="rounded-lg border border-slate-800 bg-[#0F1522] px-3 py-1.5 text-[12px] text-slate-300 hover:border-blue-500/60 hover:text-white transition-colors"
          >
            {preset.title}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-5 rounded-xl border border-slate-800/80 bg-[#0F1522] p-6">
          <div className="space-y-4">
            <div>
              <label htmlFor="cf-title" className="block text-[13px] font-medium text-slate-200 mb-1.5">
                Video Title
              </label>
              <input
                id="cf-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Java Virtual Threads in Spring Boot 3.2"
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cf-topic" className="block text-[13px] font-medium text-slate-200 mb-1.5">
                Topic or Core Question
              </label>
              <textarea
                id="cf-topic"
                rows={3}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Explain how Redis cache stampede works in Spring Boot applications."
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cf-custom" className="block text-[13px] font-medium text-slate-200 mb-1.5">
                Custom Guidance (Optional)
              </label>
              <textarea
                id="cf-custom"
                rows={2}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Include a Spring Boot YAML snippet, contrast blocking I/O vs unmounting, and end with production gotchas."
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800/70">
            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ContentCategory)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="Artificial Intelligence">Artificial Intelligence</option>
                <option value="Java & Backend Engineering">Java & Backend Engineering</option>
                <option value="Cloud & DevOps">Cloud & DevOps</option>
                <option value="System Design">System Design</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Video Type</label>
              <select
                value={videoType}
                onChange={(e) => handleVideoTypeChange(e.target.value as VideoType)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="YouTube Long Video">YouTube Long Video</option>
                <option value="YouTube Short">YouTube Short</option>
                <option value="Instagram Reel">Instagram Reel</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Aspect Ratio</label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="16:9">16:9 (1920 × 1080)</option>
                <option value="9:16">9:16 (1080 × 1920)</option>
                <option value="1:1">1:1 (1080 × 1080)</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">
                Target Duration (seconds)
              </label>
              <input
                type="number"
                min={25}
                max={480}
                value={targetDurationSec}
                onChange={(e) => setTargetDurationSec(Number(e.target.value) || 55)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 font-mono tabular-nums text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Visual Style</label>
              <select
                value={visualStyle}
                onChange={(e) => setVisualStyle(e.target.value as VisualStyle)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="Modern Technical Explainer">Modern Technical Explainer</option>
                <option value="Blueprint Architecture">Blueprint Architecture</option>
                <option value="Code Walkthrough Focus">Code Walkthrough Focus</option>
                <option value="High-Contrast Editorial">High-Contrast Editorial</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Narration Voice</label>
              <select
                value={narrationVoice}
                onChange={(e) => setNarrationVoice(e.target.value as NarrationVoice)}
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
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Target Platform</label>
              <select
                value={targetPlatform}
                onChange={(e) =>
                  setTargetPlatform(e.target.value as 'YouTube' | 'Instagram' | 'Cross-Platform')
                }
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="YouTube">YouTube</option>
                <option value="Instagram">Instagram</option>
                <option value="Cross-Platform">Cross-Platform</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Language</label>
              <input
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Target Audience</label>
              <input
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-slate-200 mb-1.5">Narration Tone</label>
            <input
              value={narrationStyle}
              onChange={(e) => setNarrationStyle(e.target.value)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3.5 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {formError && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-[13px] text-red-300">
              {formError}
            </p>
          )}
        </div>

        {/* Cost Approval Summary */}
        <div className="space-y-5 rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 sticky top-24">
          <h2 className="font-display text-[15px] font-semibold text-slate-100">
            Estimated Run Cost
          </h2>
          <dl className="space-y-2.5 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-slate-400">AI Script (~{scriptEst.outputTokens} tok)</dt>
              <dd className="font-mono tabular-nums text-slate-200">{formatUsd(scriptEst.estimatedCostUsd)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Voiceover (~{estChars} chars)</dt>
              <dd className="font-mono tabular-nums text-slate-200">{formatUsd(ttsEst.estimatedCostUsd)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">MP4 Render ({targetDurationSec}s)</dt>
              <dd className="font-mono tabular-nums text-slate-200">{formatUsd(renderEst.estimatedCostUsd)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-800 pt-2.5 font-medium">
              <dt className="text-slate-200">Total Estimated</dt>
              <dd className="font-mono tabular-nums text-blue-300">{formatUsd(totalEstUsd)}</dd>
            </div>
          </dl>

          <p className="text-[11.5px] leading-relaxed text-slate-500">
            Estimated before running. Video frames are rendered programmatically (no Veo costs) and served directly for download with zero permanent storage.
          </p>

          <div className="space-y-2 pt-1">
            <button
              type="submit"
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
            >
              Create & Generate Script
            </button>
            <button
              type="button"
              onClick={() => submitProject(false)}
              className="w-full rounded-lg border border-slate-700/80 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 transition-colors"
            >
              Save Draft Only
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="w-full rounded-lg px-4 py-2 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
