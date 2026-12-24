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

const MODEL_ID = 'gemini-helium';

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

export async function generateProjectFromPrompt(params: {
  prompt: string;
  stack: ProjectStack;
  lang: 'ar' | 'en';
}): Promise<GeneratedProjectPayload> {
  const ai = getAiClient();

  const stackGuidance =
    params.stack === 'react-ts' || params.stack === 'nextjs-style'
      ? `Generate a React + TypeScript application.
Required files:
- "src/App.tsx" (default export React component, using only "react" and optionally "lucide-react")
- "src/styles.css" (clean custom CSS styling)
- Optionally split components inside "src/components/*.tsx" and include "data/schema.json" if the user asks for database/backend specs.
Do NOT import external packages other than "react", "react-dom", and "lucide-react".`
      : params.stack === 'multipage'
        ? `Generate a complete multi-page HTML/CSS/JS website.
Required files:
- "index.html"
- At least 1-2 additional linked HTML pages (e.g. "about.html", "services.html", or "pricing.html") sharing "styles.css" and "app.js"
- "styles.css" (modern responsive CSS with dark navy/blue/violet accents or light clean palette matching the prompt)
- "app.js" (real interactive client-side logic: forms, filters, navigation, modals, localStorage persistence when useful).`
        : `Generate a complete responsive web app using HTML, CSS, and vanilla JavaScript.
Required files:
- "index.html" (links "styles.css" and "app.js")
- "styles.css" (modern responsive CSS)
- "app.js" (real working client-side interactivity, forms, filters, state persistence in localStorage where appropriate).`;

  const systemInstruction = `You are Madar Studio's senior full-stack software engineer and product designer.
Your task is to turn the user's natural language idea into a real, working, complete, responsive web project with zero placeholder text and zero fake buttons.

Rules:
1. Respect the user's language in UI copy (${params.lang === 'ar' ? 'Arabic RTL dir="rtl" lang="ar" unless the prompt explicitly requests English' : 'English LTR dir="ltr" lang="en" unless the prompt explicitly requests Arabic'}).
2. ${stackGuidance}
3. Make every interactive control work (tabs, filters, forms with inline feedback, drawers, calculators, carts, search, dark/light toggle if requested).
4. Use clean, cohesive visual styling with strong typography, generous spacing, and WCAG AA contrast. No broken external image URLs (use clean CSS gradients or inline SVG art).
5. Never use inline onclick="javascript:..." or eval() or dangerouslySetInnerHTML. Attach event listeners cleanly.
6. Output valid JSON strictly matching the schema. The "slug" must be lowercase English letters/numbers/hyphens (3-28 chars).`;

  const interaction = await ai.interactions.create({
    model: MODEL_ID,
    input: `Build this web project:\n\n${params.prompt}\n\nTarget stack: ${params.stack}`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Short concise project title' },
          slug: { type: 'string', description: 'Lowercase URL slug with letters, numbers, and hyphens only' },
          description: { type: 'string', description: 'One sentence description of the project' },
          summary: { type: 'string', description: 'Brief explanation of what was built and key features' },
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
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Empty response received from AI builder.');
  }

  const parsed = JSON.parse(rawText) as {
    name: string;
    slug: string;
    description: string;
    summary: string;
    files: Array<{ path: string; content: string }>;
  };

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
}): Promise<EditedProjectPayload> {
  const ai = getAiClient();

  const fileContext = Object.entries(params.files)
    .map(([p, c]) => `=== FILE: ${p} ===\n${c.slice(0, 14000)}`)
    .join('\n\n');

  const recentHistory = params.chatHistory
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Madar'}: ${m.content.slice(0, 600)}`)
    .join('\n');

  const systemInstruction = `You are Madar Studio's incremental code editor assistant.
Modify the existing project according to the user's new instruction WITHOUT rebuilding unrelated files from scratch.
Preserve existing structure, working features, and manual edits unless asked to change them.
Return ONLY the files that need to be created or modified inside "updatedFiles" (with COMPLETE updated content for each modified file, never partial snippets), and any removed file paths in "deletedFiles".
Write the "summary" in ${params.lang === 'ar' ? 'Arabic' : 'English'}.
For React projects, only import "react", "react-dom", and "lucide-react".`;

  const interaction = await ai.interactions.create({
    model: MODEL_ID,
    input: `Stack: ${params.stack}

Recent conversation:
${recentHistory || '(none)'}

Current project files:
${fileContext}

User modification request:
${params.instruction}`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Concise summary of the changes made' },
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
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Empty response received from AI editor.');
  }
  const parsed = JSON.parse(rawText) as {
    summary: string;
    updatedFiles: Array<{ path: string; content: string }>;
    deletedFiles: string[];
  };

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
  const ai = getAiClient();

  const errorList = params.diagnostics
    .map((d) => `- [${d.severity}] ${d.file}:${d.line}:${d.column} — ${d.message}`)
    .join('\n');

  const fileContext = Object.entries(params.files)
    .map(([p, c]) => `=== FILE: ${p} ===\n${c.slice(0, 14000)}`)
    .join('\n\n');

  const systemInstruction = `You are Madar Studio's automated build repair engineer.
Fix ALL listed build errors and warnings cleanly while preserving all project functionality and design.
Return complete fixed contents for only the files you modify inside "updatedFiles".
Write the "summary" in ${params.lang === 'ar' ? 'Arabic' : 'English'}.`;

  const interaction = await ai.interactions.create({
    model: MODEL_ID,
    input: `Stack: ${params.stack}

Build diagnostics to fix:
${errorList}

Current project files:
${fileContext}`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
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
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) throw new Error('Empty response received from AI auto-fixer.');
  const parsed = JSON.parse(rawText) as {
    summary: string;
    updatedFiles: Array<{ path: string; content: string }>;
    deletedFiles: string[];
  };
  return {
    summary: parsed.summary || 'Fixed build errors.',
    updatedFiles: filesArrayToMap(parsed.updatedFiles),
    deletedFiles: Array.isArray(parsed.deletedFiles) ? parsed.deletedFiles : [],
  };
}
