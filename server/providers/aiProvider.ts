import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { SERVER_CONFIG, resolveVertexLocation } from '../config';
import type {
  ContentCategory,
  Difficulty,
  VideoScript,
  VideoType,
  StoryboardScene,
} from '../../src/types/studio';

// Module-scope shared client respecting Vertex AI primary on GCP & server-side GEMINI_API_KEY in preview
let sharedAiClient: GoogleGenAI | null = null;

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
    .max(20),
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

  const systemInstruction = `You are a world-class educational storytelling director and principal software architect scripting cinematic 3D-animated videos for YouTube and Instagram.
GOLDEN RULE: Even a 6-year-old should immediately understand the concept from the visual analogy, while an experienced software engineer still finds every technical detail 100% accurate.
Follow this 9-step storytelling arc:
1. Hook (visually intriguing question)
2. Introduction
3. Real-world analogy (boxes, paths, recipes, mailboxes, etc.)
4. 3D Visualization
5. Technical explanation (introduce terms gently and explain immediately)
6. Practical example / readable code
7. Internal working (what happens behind the scenes in memory/CPU)
8. Recap
9. Memorable closing visual or question
Prioritize crystal-clear spoken English for a friendly female presenter ("Maya"). Never invent benchmark numbers.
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
        videoPrompt: z.string().optional(),
        cameraMovement: z.string().optional(),
        environmentDescription: z.string().optional(),
        characterAction: z.string().optional(),
        transitionToNext: z.string().optional(),
        soundEffects: z.array(z.string()).max(5).optional(),
        kidFriendlyAnalogy: z.string().optional(),
        visualMode: z.enum(['ai_3d_video', 'motion_graphic', 'code_overlay']).optional(),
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
                col: z.number().min(0).max(12),
                row: z.number().min(0).max(12),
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
    .max(30),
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
  const desiredCount = Math.min(24, Math.max(6, input.targetSceneCount ?? 10));

  const systemInstruction = `You are a cinematic 3D Creative Director converting an educational script into a visual-first, explanation-rich storyboard for BOTH Vertex AI Veo 3.1 / Gemini Omni 3D video generation AND high-res architecture/block-diagram/code overlays.
Rules:
1. Create ${desiredCount} detailed, explanation-focused scenes covering the entire script chronologically. Do NOT compress complex topics into too few scenes—break each concept, sub-step, block diagram, and code line into its own dedicated visual scene!
2. NEVER create flat PowerPoint-style title slides or plain bullet slides. Every scene must be either a real 3D CGI scene ('ai_3d_video') or a full-screen architecture/data-flow/code visual ('motion_graphic' / 'code_overlay').
3. Default hooks, analogies, concept explanations, and conclusions to 'ai_3d_video' (real 3D CGI). Use 'motion_graphic' (with a full 'diagram' of 3-6 connected nodes + data labels, or 'apiExample'/'comparison') for system/data flows, and 'code_overlay' (with 'codeBlock') for exact readable code.
4. CRITICAL — NEVER write vague descriptions like "explain Java variables"! For EVERY scene, direct EXACTLY what appears on screen, where each element sits (left/center/right/top/bottom), exact colors, and second-by-second motion:
   - 'videoPrompt': Shot-level cinematic 3D CGI prompt ("SHOT N — Exact On-Screen Framing...") featuring our female presenter Maya interacting physically with glowing 3D props (glass containers, colored blocks, glowing tubes, physical metaphors) filling the frame, PBR materials, volumetric lighting, soft shadows, depth of field. NEVER ask for any text, letters, numbers, labels, or code inside 'videoPrompt'.
   - 'cameraMovement': Specific shot direction (e.g. 'smooth dolly push-in framing Maya left and glowing glass box right').
   - 'environmentDescription': Rich 3D setting description.
   - 'characterAction': Exact physical action Maya performs with her hands/props.
   - 'transitionToNext': Cinematic transition (e.g. 'zoom into box transforming into memory city', 'light sweep match cut').
   - 'soundEffects': 1-3 subtle SFX cues (e.g. 'soft chime', 'glass click', 'whoosh').
   - 'kidFriendlyAnalogy': Simple 1-sentence analogy a 6-year-old instantly gets.
   - 'visualMode': 'ai_3d_video' for storytelling/analogies/concepts, 'code_overlay' for exact syntax breakdowns, 'motion_graphic' for full-screen architecture/data diagrams.
4b. Only include 'codeBlock', 'diagram', 'apiExample', 'comparison', or 'steps' on 'code_overlay' or 'motion_graphic' scenes. Leave those fields off 'ai_3d_video' scenes. Every 'motion_graphic' scene MUST include a populated 'diagram' (or 'apiExample'/'comparison') so the screen is filled with data and connections.
5. Keep 'narrationText' warm, conversational, and natural for female TTS voiceover.
THESE RULES OVERRIDE ANY EARLIER ONES:
- One scene = one small idea. narrationText is at most 18 words (about 7 seconds), in simple English for beginners. Never use a term before explaining it.
- Visuals build step by step: each scene keeps the same objects and colours as the previous one and adds or changes exactly one thing that the narration is saying.
- onScreenText: 1 to 3 labels of at most 4 words each, naming what is visible.
- videoPrompt is required: describe the setting, objects and ONE simple action. Do not ask for any written text, code or labels inside the video.
- visualMode is 'ai_3d_video' for hooks and analogies. Use 'code_overlay' (with codeBlock) or 'motion_graphic' (with diagram, steps or comparison) wherever exact text must be readable.`;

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
            videoPrompt: { type: 'string' },
            cameraMovement: { type: 'string' },
            environmentDescription: { type: 'string' },
            characterAction: { type: 'string' },
            transitionToNext: { type: 'string' },
            soundEffects: { type: 'array', items: { type: 'string' } },
            kidFriendlyAnalogy: { type: 'string' },
            visualMode: { type: 'string', enum: ['ai_3d_video', 'motion_graphic', 'code_overlay'] },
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
            'videoPrompt',
            'visualMode',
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
