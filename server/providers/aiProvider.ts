import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { SERVER_CONFIG } from '../config';
import type {
  ContentCategory,
  Difficulty,
  VideoScript,
  VideoType,
  StoryboardScene,
} from '../../src/types/studio';

// Module-scope shared client respecting Vertex AI primary on GCP & server-side GEMINI_API_KEY in preview
let sharedAiClient: GoogleGenAI | null = null;

function resolveVertexLocation(region: string): string {
  const normalized = region.trim().toLowerCase();
  if (normalized === 'global' || normalized === 'us' || normalized === 'eu') {
    return normalized;
  }
  if (normalized.startsWith('us-')) return 'us';
  if (normalized.startsWith('europe-')) return 'eu';
  return 'global';
}

function getAiClient(): { client: GoogleGenAI; provider: 'vertex-ai' | 'gemini-api' } {
  if (SERVER_CONFIG.useVertexAi) {
    if (!sharedAiClient) {
      sharedAiClient = new GoogleGenAI({
        vertexai: true,
        project: SERVER_CONFIG.gcpProjectId,
        location: resolveVertexLocation(SERVER_CONFIG.gcpRegion),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return { client: sharedAiClient, provider: 'vertex-ai' };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'AI provider is not configured. Configure GOOGLE_CLOUD_PROJECT with USE_VERTEX_AI=true (GCP) or GEMINI_API_KEY in Secrets.'
    );
  }

  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { client: sharedAiClient, provider: 'gemini-api' };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delay = 600 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastError;
}

const scriptResponseSchema = z.object({
  title: z.string().min(3),
  hook: z.string().min(10),
  sections: z
    .array(
      z.object({
        heading: z.string().min(2),
        narration: z.string().min(15),
        visualHint: z.string().min(4),
        durationSec: z.number().min(4).max(120),
      })
    )
    .min(2)
    .max(12),
  conclusion: z.string().min(10),
  callToAction: z.string().min(5),
  codeSnippetNotes: z.string().optional(),
});

export interface GenerateScriptInput {
  title: string;
  topic: string;
  customPrompt?: string;
  category: ContentCategory;
  targetAudience: string;
  difficulty: Difficulty;
  language: string;
  videoType: VideoType;
  targetDurationSec: number;
  action?: 'generate' | 'regenerate' | 'rewrite' | 'shorten' | 'expand' | 'improve';
  existingScript?: string;
}

export async function generateEducationalScript(
  input: GenerateScriptInput
): Promise<VideoScript> {
  const { client, provider } = getAiClient();
  const action = input.action || 'generate';
  const targetWords = Math.max(80, Math.round((input.targetDurationSec / 60) * 145));

  const actionInstruction: Record<string, string> = {
    generate: 'Write a fresh, technically accurate educational video script.',
    regenerate: 'Write an alternative, sharper educational script from a different teaching angle.',
    rewrite: 'Rewrite the existing script for stronger clarity, tighter pacing, and better narration flow.',
    shorten: `Condense the existing script to roughly ${Math.max(70, Math.round(targetWords * 0.72))} words while keeping all key technical facts.`,
    expand: `Expand the existing script to roughly ${Math.round(targetWords * 1.28)} words with a clearer practical example and deeper edge-case explanation.`,
    improve: 'Upgrade technical accuracy, replace vague phrasing with concrete engineering terminology, and strengthen the opening hook.',
  };

  const systemInstruction = `You are a principal software architect and technical educator scripting faceless educational videos for YouTube and Instagram.
Prioritize crystal-clear engineering accuracy, crisp spoken English (natural for text-to-speech), and programmatic visual cues (architecture diagrams, code walkthroughs, flowcharts, comparisons).
Never invent benchmark numbers or claim unverified code was executed in production.
Target duration: ~${input.targetDurationSec} seconds (~${targetWords} spoken words).
Language: ${input.language}.`;

  const prompt = `Action: ${actionInstruction[action]}
Project Title: ${input.title}
Topic: ${input.topic}
Category: ${input.category}
Audience: ${input.targetAudience}
Difficulty: ${input.difficulty}
Video Format: ${input.videoType}
${input.customPrompt ? `Custom Guidance: ${input.customPrompt}` : ''}
${input.existingScript && action !== 'generate' ? `Existing Script to Revise:\n${input.existingScript.slice(0, 6000)}` : ''}

Return strictly valid JSON with keys: title, hook, sections (array of { heading, narration, visualHint, durationSec }), conclusion, callToAction, codeSnippetNotes.
Keep narration sentences concise and spoken-friendly for TTS. Include practical Spring Boot / Java / AI / Cloud details where relevant.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      hook: { type: 'string' },
      sections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            heading: { type: 'string' },
            narration: { type: 'string' },
            visualHint: { type: 'string' },
            durationSec: { type: 'number' },
          },
          required: ['heading', 'narration', 'visualHint', 'durationSec'],
        },
      },
      conclusion: { type: 'string' },
      callToAction: { type: 'string' },
      codeSnippetNotes: { type: 'string' },
    },
    required: ['title', 'hook', 'sections', 'conclusion', 'callToAction'],
  };

  const interaction = await withRetry(() =>
    client.interactions.create({
      model: SERVER_CONFIG.geminiModel,
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: jsonSchema,
      },
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI returned an empty script response. Please retry.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('AI returned invalid JSON for the script. Please retry.');
  }

  const parsed = scriptResponseSchema.parse(parsedJson);
  const sections = parsed.sections.map((s, idx) => ({
    id: `sec-${idx + 1}`,
    ...s,
  }));

  const fullText = [
    parsed.hook,
    ...sections.map((s) => s.narration),
    parsed.conclusion,
    parsed.callToAction,
  ].join('\n\n');

  const estimatedTotalSec = Math.max(
    18,
    Math.round(sections.reduce((acc, s) => acc + s.durationSec, 0) + 12)
  );

  return {
    title: parsed.title,
    hook: parsed.hook,
    sections,
    conclusion: parsed.conclusion,
    callToAction: parsed.callToAction,
    fullText,
    estimatedTotalSec,
    codeSnippetNotes: parsed.codeSnippetNotes,
    generatedAt: new Date().toISOString(),
    modelUsed: SERVER_CONFIG.geminiModel,
    providerUsed: provider,
    tokenUsage: {
      inputTokens: estimateTokens(systemInstruction + prompt),
      outputTokens: estimateTokens(rawText),
    },
  };
}

const sceneVisualTypes = [
  'title_intro',
  'animated_text',
  'code_walkthrough',
  'architecture_diagram',
  'flowchart',
  'api_request_response',
  'database_interaction',
  'comparison',
  'step_by_step',
  'animated_icons',
  'conclusion',
] as const;

const storyboardResponseSchema = z.object({
  scenes: z
    .array(
      z.object({
        title: z.string().min(2),
        narrationText: z.string().min(8),
        estimatedDurationSec: z.number().min(4).max(45),
        visualType: z.enum(sceneVisualTypes),
        visualDescription: z.string().min(4),
        onScreenText: z.array(z.string()).max(5),
        animationInstructions: z.string().min(4),
        transition: z.enum(['fade', 'slideleft', 'slideright', 'wipeleft', 'smoothleft']).default('fade'),
        highlightKeywords: z.array(z.string()).max(8),
        codeBlock: z
          .object({
            language: z.string(),
            filename: z.string().optional(),
            code: z.string(),
            highlightLines: z.array(z.number()),
            annotations: z.array(z.object({ line: z.number(), text: z.string() })).optional(),
          })
          .optional(),
        diagram: z
          .object({
            nodes: z.array(
              z.object({
                id: z.string(),
                label: z.string(),
                sublabel: z.string().optional(),
                role: z.enum(['client', 'gateway', 'service', 'cache', 'database', 'queue', 'ai', 'external']),
                col: z.number().min(0).max(3),
                row: z.number().min(0).max(2),
              })
            ),
            edges: z.array(
              z.object({
                from: z.string(),
                to: z.string(),
                label: z.string().optional(),
                style: z.enum(['solid', 'dashed']).optional(),
                animated: z.boolean().optional(),
              })
            ),
          })
          .optional(),
        apiExample: z
          .object({
            method: z.enum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']),
            endpoint: z.string(),
            requestBody: z.string().optional(),
            statusCode: z.number(),
            responseBody: z.string(),
          })
          .optional(),
        comparison: z
          .object({
            leftTitle: z.string(),
            leftPoints: z.array(z.string()),
            rightTitle: z.string(),
            rightPoints: z.array(z.string()),
          })
          .optional(),
        steps: z
          .array(
            z.object({
              number: z.number(),
              title: z.string(),
              detail: z.string(),
            })
          )
          .optional(),
      })
    )
    .min(2)
    .max(12),
});

export interface GenerateStoryboardInput {
  title: string;
  topic: string;
  category: ContentCategory;
  aspectRatio: '16:9' | '9:16' | '1:1';
  visualStyle: string;
  scriptText: string;
  targetSceneCount?: number;
}

export async function generateStoryboardFromScript(
  input: GenerateStoryboardInput
): Promise<{
  scenes: StoryboardScene[];
  tokenUsage: { inputTokens: number; outputTokens: number };
  providerUsed: 'vertex-ai' | 'gemini-api';
}> {
  const { client, provider } = getAiClient();
  const desiredCount = Math.min(8, Math.max(4, input.targetSceneCount ?? 5));

  const systemInstruction = `You are a technical video director converting an approved educational script into a structured JSON storyboard for a programmatic SVG/FFmpeg renderer.
Rules:
1. Create ${desiredCount} high-impact scenes covering the entire script chronologically.
2. Start with 'title_intro' and end with 'conclusion'.
3. Include rich structured visual payloads so every scene renders real technical graphics:
   - For 'architecture_diagram', 'flowchart', or 'database_interaction': include 'diagram' with 3 to 5 nodes (col 0..3, row 0..2) and directed 'edges'.
   - For 'code_walkthrough': include 'codeBlock' with realistic, concise Java / Spring Boot / SQL / YAML / Python code (8-16 lines max, readable on video!), highlightLines (1-based), and short annotations.
   - For 'comparison': include 'comparison' with leftTitle, leftPoints (3-4 crisp lines), rightTitle, rightPoints (3-4 crisp lines).
   - For 'api_request_response': include 'apiExample' with method, endpoint, statusCode, requestBody, responseBody.
   - For 'step_by_step': include 'steps' with 3-4 numbered steps.
4. Keep 'narrationText' crisp and natural for TTS voiceover.`;

  const prompt = `Title: ${input.title}
Topic: ${input.topic}
Category: ${input.category}
Aspect Ratio: ${input.aspectRatio}
Visual Style: ${input.visualStyle}

Approved Script:
${input.scriptText.slice(0, 7500)}

Output strictly valid JSON matching { "scenes": [...] }.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      scenes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            narrationText: { type: 'string' },
            estimatedDurationSec: { type: 'number' },
            visualType: { type: 'string', enum: [...sceneVisualTypes] },
            visualDescription: { type: 'string' },
            onScreenText: { type: 'array', items: { type: 'string' } },
            animationInstructions: { type: 'string' },
            transition: { type: 'string', enum: ['fade', 'slideleft', 'slideright', 'wipeleft', 'smoothleft'] },
            highlightKeywords: { type: 'array', items: { type: 'string' } },
            codeBlock: {
              type: 'object',
              properties: {
                language: { type: 'string' },
                filename: { type: 'string' },
                code: { type: 'string' },
                highlightLines: { type: 'array', items: { type: 'number' } },
                annotations: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { line: { type: 'number' }, text: { type: 'string' } },
                    required: ['line', 'text'],
                  },
                },
              },
              required: ['language', 'code', 'highlightLines'],
            },
            diagram: {
              type: 'object',
              properties: {
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      label: { type: 'string' },
                      sublabel: { type: 'string' },
                      role: {
                        type: 'string',
                        enum: ['client', 'gateway', 'service', 'cache', 'database', 'queue', 'ai', 'external'],
                      },
                      col: { type: 'number' },
                      row: { type: 'number' },
                    },
                    required: ['id', 'label', 'role', 'col', 'row'],
                  },
                },
                edges: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      from: { type: 'string' },
                      to: { type: 'string' },
                      label: { type: 'string' },
                      style: { type: 'string', enum: ['solid', 'dashed'] },
                      animated: { type: 'boolean' },
                    },
                    required: ['from', 'to'],
                  },
                },
              },
              required: ['nodes', 'edges'],
            },
            apiExample: {
              type: 'object',
              properties: {
                method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] },
                endpoint: { type: 'string' },
                requestBody: { type: 'string' },
                statusCode: { type: 'number' },
                responseBody: { type: 'string' },
              },
              required: ['method', 'endpoint', 'statusCode', 'responseBody'],
            },
            comparison: {
              type: 'object',
              properties: {
                leftTitle: { type: 'string' },
                leftPoints: { type: 'array', items: { type: 'string' } },
                rightTitle: { type: 'string' },
                rightPoints: { type: 'array', items: { type: 'string' } },
              },
              required: ['leftTitle', 'leftPoints', 'rightTitle', 'rightPoints'],
            },
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  number: { type: 'number' },
                  title: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['number', 'title', 'detail'],
              },
            },
          },
          required: [
            'title',
            'narrationText',
            'estimatedDurationSec',
            'visualType',
            'visualDescription',
            'onScreenText',
            'animationInstructions',
            'transition',
            'highlightKeywords',
          ],
        },
      },
    },
    required: ['scenes'],
  };

  const interaction = await withRetry(() =>
    client.interactions.create({
      model: SERVER_CONFIG.geminiModel,
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: jsonSchema,
      },
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI returned an empty storyboard response. Please retry.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('AI returned invalid JSON for the storyboard. Please retry.');
  }

  const parsed = storyboardResponseSchema.parse(parsedJson);

  const scenes: StoryboardScene[] = parsed.scenes.map((scene, i) => ({
    id: `sc-${Date.now()}-${i + 1}`,
    order: i + 1,
    ...scene,
  }));

  return {
    scenes,
    tokenUsage: {
      inputTokens: estimateTokens(systemInstruction + prompt),
      outputTokens: estimateTokens(rawText),
    },
    providerUsed: provider,
  };
}
