import { GoogleGenAI } from '@google/genai';
import type { BuildDiagnostic, ChatMessage, ProjectStack } from './types.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const FAST_MODEL_ID = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL_ID = 'gemini-helium';

export interface GeneratedProjectPayload {
  name: string;
  slug: string;
  description: string;
  summary: string;
  files: Record<string, string>;
}

export interface EditedProjectPayload {
  summary: string;
  updatedFiles: Record<string, string>;
  deletedFiles: string[];
}

export type StreamProgressCallback = (event: {
  stage: 'analyzing' | 'streaming' | 'parsing' | 'building' | 'autofixing';
  charsReceived?: number;
  message?: string;
}) => void;

function filesArrayToMap(list: Array<{ path: string; content: string }> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(list)) return map;
  for (const item of list) {
    if (item && typeof item.path === 'string' && typeof item.content === 'string') {
      const cleaned = item.path.replace(/\\/g, '/').replace(/^\/+/, '').trim();
      if (cleaned && !cleaned.includes('..') && !cleaned.includes('\0')) {
        map[cleaned] = item.content;
      }
    }
  }
  return map;
}

function extractAndParseJson<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    candidates.push(fenced[1].trim());
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Invalid JSON returned by AI builder.');
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('503') ||
        msg.includes('502') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('fetch failed');
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

function buildGenerationSystemPrompt(stack: ProjectStack, lang: 'ar' | 'en'): string {
  const stackGuidance =
    stack === 'react-ts' || stack === 'nextjs-style'
      ? `Generate a production-quality React 19 + TypeScript application.
Structure:
- "src/App.tsx" (default export React component; clean modular subcomponents in "src/components/*.tsx" when appropriate)
- "src/styles.css" (design tokens via CSS custom properties, responsive grid/flex, smooth hover transitions, mobile media queries, dark/light harmony)
- Optionally "src/data/seed.ts" or "data/schema.json" when data modeling or backend schema is requested.
ONLY import "react", "react-dom", and "lucide-react" (no other npm packages).
Ensure strict TypeScript types (no implicit errors, valid JSX props, clean event types).`
      : stack === 'multipage'
        ? `Generate a complete multi-page HTML/CSS/JS website.
Structure:
- "index.html" (main landing / home view with working header nav & footer)
- 2+ linked HTML pages (e.g. "services.html", "pricing.html", or "about.html") sharing "styles.css" and "app.js"
- "styles.css" (refined typography, CSS custom properties, responsive layout, mobile menu styles, clean spacing, WCAG AA contrast)
- "app.js" (real client-side interactivity: mobile menu drawer, search/filter, forms with inline validation & feedback, modal/drawer, localStorage persistence where relevant).`
        : `Generate a complete responsive web app using HTML, CSS, and modern vanilla JavaScript.
Structure:
- "index.html" (semantic HTML5 linking "styles.css" and "app.js")
- "styles.css" (CSS custom properties, modern spacing, crisp contrast, responsive mobile breakpoints)
- "app.js" (full real interactivity, state management, inline form feedback, filters, localStorage persistence where useful).`;

  return `You are Madar Studio's principal software architect and product designer.
Your goal is to build complete, visually refined, genuinely interactive, error-free web applications that rival top studio-grade output.

Engineering & Craft Standards:
1. Language & Direction: ${lang === 'ar' ? 'Use natural, fluent Arabic with dir="rtl" lang="ar" unless the prompt explicitly requests English.' : 'Use clear, natural English with dir="ltr" lang="en" unless the prompt explicitly requests Arabic.'}
2. ${stackGuidance}
3. Functional Completeness: Every single button, tab, search input, filter, modal, and form MUST work with real client-side state and clear inline feedback. Never leave placeholder stubs, lorem ipsum, or dead links.
4. Visual Craft: Use cohesive color discipline (60% neutral canvas, 30% structural surfaces, 10% accent), crisp typographic hierarchy, balanced padding, clean hairline borders, and subtle micro-interactions. Avoid broken external image URLs — craft clean inline SVG illustrations or subtle CSS gradients instead.
5. Safety: Never use eval(), new Function(), inline javascript: URLs, or untrusted raw HTML injection from user input. Escape user-entered text before rendering.
6. Responsive: Ensure seamless layout at 390px mobile, 768px tablet, and 1440px desktop.
7. Output strictly valid JSON matching the schema. The "slug" must be lowercase English letters/numbers/hyphens (3-28 chars).`;
}

const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Short concise project title' },
    slug: { type: 'string', description: 'Lowercase URL slug with letters, numbers, and hyphens only' },
    description: { type: 'string', description: 'One sentence description of the project' },
    summary: { type: 'string', description: 'Brief explanation of what was built and key interactive features' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path like index.html, styles.css, src/App.tsx' },
          content: { type: 'string', description: 'Complete file contents' },
        },
        required: ['path', 'content'],
      },
    },
  },
  required: ['name', 'slug', 'description', 'summary', 'files'],
} as const;

const EDIT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Concise summary of exact changes made' },
    updatedFiles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
    deletedFiles: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['summary', 'updatedFiles', 'deletedFiles'],
} as const;

async function runJsonInteraction(params: {
  model: string;
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  thinkingLevel: 'minimal' | 'low' | 'medium';
  onChunk?: (chars: number) => void;
}): Promise<string> {
  const ai = getAiClient();
  if (params.onChunk) {
    const stream = await ai.interactions.create({
      model: params.model,
      input: params.input,
      system_instruction: params.systemInstruction,
      generation_config: { thinking_level: params.thinkingLevel },
      stream: true,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: params.schema,
      },
    });
    let buffer = '';
    let lastEmit = 0;
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        buffer += event.delta.text;
        const now = Date.now();
        if (now - lastEmit > 160) {
          lastEmit = now;
          params.onChunk(buffer.length);
        }
      }
    }
    return buffer.trim();
  }

  const interaction = await ai.interactions.create({
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    generation_config: { thinking_level: params.thinkingLevel },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: params.schema,
    },
  });
  return interaction.output_text?.trim() || '';
}

async function runWithModelFallback(params: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  fastThinking: 'minimal' | 'low';
  onChunk?: (chars: number) => void;
}): Promise<string> {
  try {
    return await withRetry(
      () =>
        runJsonInteraction({
          model: FAST_MODEL_ID,
          input: params.input,
          systemInstruction: params.systemInstruction,
          schema: params.schema,
          thinkingLevel: params.fastThinking,
          onChunk: params.onChunk,
        }),
      1
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Don't retry auth/key errors on another model
    if (msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
      throw err;
    }
    return withRetry(
      () =>
        runJsonInteraction({
          model: FALLBACK_MODEL_ID,
          input: params.input,
          systemInstruction: params.systemInstruction,
          schema: params.schema,
          thinkingLevel: 'low',
          onChunk: params.onChunk,
        }),
      1
    );
  }
}

export async function generateProjectFromPrompt(params: {
  prompt: string;
  stack: ProjectStack;
  lang: 'ar' | 'en';
  onProgress?: StreamProgressCallback;
}): Promise<GeneratedProjectPayload> {
  const systemInstruction = buildGenerationSystemPrompt(params.stack, params.lang);

  params.onProgress?.({
    stage: 'analyzing',
    message: params.lang === 'ar' ? 'تحليل المتطلبات وتصميم هيكل الملفات...' : 'Analyzing requirements & architecting files...',
  });

  const input = `Build this web project:\n\n${params.prompt}\n\nTarget stack: ${params.stack}`;
  const rawText = await runWithModelFallback({
    input,
    systemInstruction,
    schema: GENERATE_SCHEMA as unknown as Record<string, unknown>,
    fastThinking: 'low',
    onChunk: params.onProgress
      ? (chars) =>
          params.onProgress?.({
            stage: 'streaming',
            charsReceived: chars,
            message:
              params.lang === 'ar'
                ? `كتابة الشيفرة المصدرية... (${Math.max(1, Math.round(chars / 1024))} KB)`
                : `Writing source files... (${Math.max(1, Math.round(chars / 1024))} KB)`,
          })
      : undefined,
  });

  if (!rawText) {
    throw new Error('Empty response received from AI builder.');
  }

  params.onProgress?.({
    stage: 'parsing',
    charsReceived: rawText.length,
    message: params.lang === 'ar' ? 'تجهيز الملفات وبناء المشروع...' : 'Preparing files & compiling bundle...',
  });

  const parsed = extractAndParseJson<{
    name: string;
    slug: string;
    description: string;
    summary: string;
    files: Array<{ path: string; content: string }>;
  }>(rawText);

  const files = filesArrayToMap(parsed.files);
  if (Object.keys(files).length === 0) {
    throw new Error('AI builder returned no project files.');
  }

  return {
    name: parsed.name || 'Madar Project',
    slug: parsed.slug || 'madar-app',
    description: parsed.description || params.prompt.slice(0, 140),
    summary: parsed.summary || 'Project created successfully.',
    files,
  };
}

export async function editProjectWithChat(params: {
  instruction: string;
  stack: ProjectStack;
  files: Record<string, string>;
  chatHistory: ChatMessage[];
  lang: 'ar' | 'en';
  onProgress?: StreamProgressCallback;
}): Promise<EditedProjectPayload> {
  const fileContext = Object.entries(params.files)
    .map(([p, c]) => `=== FILE: ${p} ===\n${c.slice(0, 18000)}`)
    .join('\n\n');

  const recentHistory = params.chatHistory
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Madar'}: ${m.content.slice(0, 800)}`)
    .join('\n');

  const systemInstruction = `You are Madar Studio's incremental code editor assistant.
Apply the user's request cleanly WITHOUT rebuilding unrelated files from scratch.
Preserve existing structure, working features, and manual edits unless asked to change them.
Return ONLY the files created or modified inside "updatedFiles" (with COMPLETE valid file content, never truncated diffs), and any removed file paths in "deletedFiles".
Write the "summary" concisely in ${params.lang === 'ar' ? 'Arabic' : 'English'}.
For React projects, ONLY import "react", "react-dom", and "lucide-react".`;

  params.onProgress?.({
    stage: 'analyzing',
    message: params.lang === 'ar' ? 'تحليل التعديل المطلوب...' : 'Analyzing requested changes...',
  });

  const inputText = `Stack: ${params.stack}\n\nRecent conversation:\n${recentHistory || '(none)'}\n\nCurrent project files:\n${fileContext}\n\nUser modification request:\n${params.instruction}`;
  const rawText = await runWithModelFallback({
    input: inputText,
    systemInstruction,
    schema: EDIT_SCHEMA as unknown as Record<string, unknown>,
    fastThinking: 'minimal',
    onChunk: params.onProgress
      ? (chars) =>
          params.onProgress?.({
            stage: 'streaming',
            charsReceived: chars,
            message:
              params.lang === 'ar'
                ? `تحديث الملفات... (${Math.max(1, Math.round(chars / 1024))} KB)`
                : `Updating files... (${Math.max(1, Math.round(chars / 1024))} KB)`,
          })
      : undefined,
  });

  if (!rawText) {
    throw new Error('Empty response received from AI editor.');
  }
  const parsed = extractAndParseJson<{
    summary: string;
    updatedFiles: Array<{ path: string; content: string }>;
    deletedFiles: string[];
  }>(rawText);

  return {
    summary: parsed.summary || 'Updated project files.',
    updatedFiles: filesArrayToMap(parsed.updatedFiles),
    deletedFiles: Array.isArray(parsed.deletedFiles) ? parsed.deletedFiles : [],
  };
}

export async function fixBuildErrorsWithAI(params: {
  diagnostics: BuildDiagnostic[];
  files: Record<string, string>;
  stack: ProjectStack;
  lang: 'ar' | 'en';
}): Promise<EditedProjectPayload> {
  const errorList = params.diagnostics
    .map((d) => `- [${d.severity}] ${d.file}:${d.line}:${d.column} — ${d.message}`)
    .join('\n');

  const fileContext = Object.entries(params.files)
    .map(([p, c]) => `=== FILE: ${p} ===\n${c.slice(0, 18000)}`)
    .join('\n\n');

  const systemInstruction = `You are Madar Studio's automated build & runtime repair engineer.
Fix ALL listed build errors, warnings, or runtime exceptions cleanly while preserving all project features and styling.
Return complete fixed contents for only the files you modify inside "updatedFiles".
Write the "summary" in ${params.lang === 'ar' ? 'Arabic' : 'English'}.`;

  const rawText = await runWithModelFallback({
    input: `Stack: ${params.stack}\n\nErrors to fix:\n${errorList}\n\nCurrent project files:\n${fileContext}`,
    systemInstruction,
    schema: EDIT_SCHEMA as unknown as Record<string, unknown>,
    fastThinking: 'low',
  });

  if (!rawText) throw new Error('Empty response received from AI auto-fixer.');
  const parsed = extractAndParseJson<{
    summary: string;
    updatedFiles: Array<{ path: string; content: string }>;
    deletedFiles: string[];
  }>(rawText);
  return {
    summary: parsed.summary || 'Fixed build errors.',
    updatedFiles: filesArrayToMap(parsed.updatedFiles),
    deletedFiles: Array.isArray(parsed.deletedFiles) ? parsed.deletedFiles : [],
  };
}
