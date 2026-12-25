import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Response } from 'express';
import JSZip from 'jszip';
import {
  attachAuth,
  clearSessionCookie,
  createGuestUser,
  createSession,
  hashPassword,
  requireAuth,
  revokeSession,
  setSessionCookie,
  toPublicUser,
  verifyPassword,
} from './server/auth.ts';
import type { AuthRequest } from './server/auth.ts';
import { runSandboxedBuild, writeDeploymentToDisk } from './server/builder.ts';
import {
  editProjectWithChat,
  fixBuildErrorsWithAI,
  generateProjectFromPrompt,
} from './server/gemini.ts';
import { importPublicGitHubRepo } from './server/github.ts';
import {
  createHostRoutingMiddleware,
  getBaseDomain,
  getSubdomainHost,
  isValidHostname,
  serveDeployedSite,
  verifyDomainDns,
} from './server/hosting.ts';
import {
  createId,
  DEPLOYMENTS_DIR,
  getDb,
  getProjectAssetsDir,
  initStorageDirs,
  isSlugAvailable,
  normalizeSafeRelativePath,
  removeProjectDiskData,
  resolveInside,
  sanitizeFilename,
  saveDb,
  slugify,
  syncProjectFilesToDisk,
} from './server/store.ts';
import { STARTER_TEMPLATES } from './server/templates.ts';
import type {
  BuildRecord,
  ChatMessage,
  CustomDomainRecord,
  DeploymentRecord,
  ProjectAsset,
  ProjectRecord,
  ProjectStack,
  ProjectSummary,
  RevisionSnapshot,
} from './server/types.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

function makeUniqueSlug(preferred: string): string {
  const base = slugify(preferred);
  if (isSlugAvailable(base).available) return base;
  for (let i = 2; i < 99; i++) {
    const candidate = `${base.slice(0, 34)}-${i}`;
    if (isSlugAvailable(candidate).available) return candidate;
  }
  return `${base.slice(0, 30)}-${crypto.randomBytes(2).toString('hex')}`;
}

function toProjectSummary(p: ProjectRecord): ProjectSummary {
  const db = getDb();
  const visitCount = db.visits.filter((v) => v.projectId === p.id).length;
  const customDomainsCount = db.domains.filter((d) => d.projectId === p.id).length;
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description,
    stack: p.stack,
    status: p.status,
    activeVersion: p.activeVersion,
    publishedVersion: p.publishedVersion,
    lastPublishedAt: p.lastPublishedAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    fileCount: Object.keys(p.files).length,
    assetCount: p.assets.length,
    visitCount,
    livePath: p.publishedVersion !== null ? `/site/${p.slug}/` : null,
    subdomainHost: getSubdomainHost(p.slug),
    customDomainsCount,
    lastErrorSummary: p.lastErrorSummary,
  };
}

function findOwnedProject(req: AuthRequest, projectId: string): ProjectRecord | null {
  const db = getDb();
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) return null;
  if (!req.user || project.ownerId !== req.user.id) return null;
  return project;
}

function addRevision(
  project: ProjectRecord,
  summary: string,
  source: RevisionSnapshot['source']
): RevisionSnapshot {
  const db = getDb();
  project.activeVersion += 1;
  const rev: RevisionSnapshot = {
    id: createId('rev'),
    projectId: project.id,
    version: project.activeVersion,
    summary,
    source,
    createdAt: new Date().toISOString(),
    files: { ...project.files },
  };
  db.revisions.push(rev);
  // Keep latest 40 revisions per project
  const projectRevs = db.revisions.filter((r) => r.projectId === project.id);
  if (projectRevs.length > 40) {
    const toRemove = new Set(projectRevs.slice(0, projectRevs.length - 40).map((r) => r.id));
    db.revisions = db.revisions.filter((r) => !toRemove.has(r.id));
  }
  return rev;
}

function addBuildRecord(
  project: ProjectRecord,
  buildRes: Awaited<ReturnType<typeof runSandboxedBuild>>,
  trigger: BuildRecord['trigger'],
  commitSummary: string
): BuildRecord {
  const db = getDb();
  const rec: BuildRecord = {
    id: createId('bld'),
    projectId: project.id,
    version: project.activeVersion,
    status: buildRes.status,
    durationMs: buildRes.durationMs,
    bundleSizeBytes: buildRes.bundleSizeBytes,
    fileCount: buildRes.fileCount,
    trigger,
    createdAt: new Date().toISOString(),
    logs: buildRes.logs,
    diagnostics: buildRes.diagnostics,
    commitSummary,
  };
  db.builds.push(rec);
  const projectBuilds = db.builds.filter((b) => b.projectId === project.id);
  if (projectBuilds.length > 30) {
    const toRemove = new Set(projectBuilds.slice(0, projectBuilds.length - 30).map((b) => b.id));
    db.builds = db.builds.filter((b) => !toRemove.has(b.id));
  }
  return rec;
}

function getSafeErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    return 'مفتاح خدمة الذكاء الاصطناعي غير متوفر حالياً في إعدادات الخادم (Settings > Secrets).';
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'تم تجاوز حد الطلبات مؤقتاً، يرجى المحاولة بعد قليل.';
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return 'يرجى التحقق من صحة مفتاح API في لوحة Settings > Secrets.';
  }
  return msg.slice(0, 260);
}

const VALID_STACKS = new Set<ProjectStack>(['html', 'react-ts', 'multipage', 'nextjs-style']);

function normalizeStack(input: unknown): ProjectStack {
  if (typeof input === 'string' && VALID_STACKS.has(input as ProjectStack)) {
    return input as ProjectStack;
  }
  return 'html';
}

const ALLOWED_UPLOAD_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'text/plain',
  'application/json',
  'text/css',
]);

export async function createApp(): Promise<express.Express> {
  initStorageDirs();
  const app = express();
  app.set('trust proxy', 1);

  // 1. Subdomain & verified custom domain live hosting middleware
  app.use(createHostRoutingMiddleware());

  // 2. Direct path-based live hosting (/site/:slug and /site/:slug/*)
  app.get('/site/:slug', (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const db = getDb();
    const project = db.projects.find((p) => p.slug.toLowerCase() === slug);
    if (!project || project.publishedVersion === null) {
      res.status(404).type('html').send(
        `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>الموقع غير منشور</title><style>body{background:#070b18;color:#eef2ff;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0}main{text-align:center;max-width:440px;padding:32px;border:1px solid #1e2a4a;border-radius:12px;background:#0d1426}a{color:#60a5fa}</style></head><body><main><h1>هذا الرابط غير منشور حالياً</h1><p>قد يكون المشروع قيد التطوير أو لم يُنشر بعد من داخل Madar Studio.</p><p><a href="/">العودة إلى Madar Studio</a></p></main></body></html>`
      );
      return;
    }
    if (!req.originalUrl.split('?')[0].endsWith('/')) {
      res.redirect(302, `/site/${encodeURIComponent(slug)}/`);
      return;
    }
    const served = serveDeployedSite(project, '', req, res);
    if (!served) {
      res.status(404).send('Deployment bundle not found.');
    }
  });

  app.get('/site/:slug/*', (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const subPath = (req.params as Record<string, string>)[0] || '';
    const db = getDb();
    const project = db.projects.find((p) => p.slug.toLowerCase() === slug);
    if (!project || project.publishedVersion === null) {
      res.status(404).send('Site not published.');
      return;
    }
    const served = serveDeployedSite(project, subPath, req, res);
    if (!served) {
      res.status(404).send('File not found in published site.');
    }
  });

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', attachAuth);

  // ---------- Health & Meta ----------
  app.get('/api/meta', (_req, res) => {
    res.json({
      platform: 'Madar Studio',
      baseDomain: getBaseDomain(),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // ---------- Authentication ----------
  app.get('/api/auth/me', (req: AuthRequest, res: Response) => {
    if (!req.user) {
      res.json({ user: null });
      return;
    }
    res.json({ user: toPublicUser(req.user) });
  });

  app.post('/api/auth/guest', (req: AuthRequest, res: Response) => {
    if (req.user) {
      res.json({ user: toPublicUser(req.user) });
      return;
    }
    const label = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 48)
      : 'مطور مدار';
    const user = createGuestUser(label);
    const session = createSession(user.id);
    setSessionCookie(req, res, session.token);
    res.json({ user: toPublicUser(user), token: session.token });
  });

  app.post('/api/auth/register', (req: AuthRequest, res: Response) => {
    const db = getDb();
    const name = String(req.body?.name || '').trim().slice(0, 64);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    const password = String(req.body?.password || '');

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const existing = db.users.find((u) => u.email.toLowerCase() === email && !u.isGuest);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    let userRecord = req.user?.isGuest ? req.user : null;
    if (userRecord) {
      // Upgrade guest account seamlessly so existing projects stay owned by this user
      userRecord.name = name;
      userRecord.email = email;
      userRecord.passwordHash = passwordHash;
      userRecord.isGuest = false;
      saveDb();
    } else {
      userRecord = {
        id: createId('usr'),
        name,
        email,
        passwordHash,
        isGuest: false,
        createdAt: new Date().toISOString(),
      };
      db.users.push(userRecord);
      saveDb();
    }

    const session = createSession(userRecord.id);
    setSessionCookie(req, res, session.token);
    res.status(201).json({ user: toPublicUser(userRecord), token: session.token });
  });

  app.post('/api/auth/login', (req: AuthRequest, res: Response) => {
    const db = getDb();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const user = db.users.find((u) => !u.isGuest && u.email.toLowerCase() === email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    // If logging in while holding a guest workspace with projects, keep them isolated or merge only on explicit action
    if (req.sessionTokenHash) {
      revokeSession(req.sessionTokenHash);
    }
    const session = createSession(user.id);
    setSessionCookie(req, res, session.token);
    res.json({ user: toPublicUser(user), token: session.token });
  });

  app.post('/api/auth/logout', (req: AuthRequest, res: Response) => {
    if (req.sessionTokenHash) {
      revokeSession(req.sessionTokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------- Starter Templates (Public) ----------
  app.get('/api/templates', (_req, res) => {
    res.json({
      templates: STARTER_TEMPLATES.map((t) => ({
        id: t.id,
        titleAr: t.titleAr,
        titleEn: t.titleEn,
        descriptionAr: t.descriptionAr,
        descriptionEn: t.descriptionEn,
        stack: t.stack,
        image: t.image,
        fileCount: Object.keys(t.files).length,
      })),
    });
  });

  // ---------- Domain Slug Availability Check ----------
  app.get('/api/domains/check', (req: AuthRequest, res: Response) => {
    const slug = String(req.query.slug || '').toLowerCase().trim();
    const excludeProjectId = typeof req.query.excludeProjectId === 'string' ? req.query.excludeProjectId : undefined;
    const check = isSlugAvailable(slug, excludeProjectId);
    res.json({
      slug,
      available: check.available,
      reason: check.reason || null,
      subdomainHost: getSubdomainHost(slug || 'app'),
    });
  });

  // ---------- Protected Routes Below ----------
  app.get('/api/dashboard/overview', requireAuth, (req: AuthRequest, res: Response) => {
    const db = getDb();
    const userProjects = db.projects.filter((p) => p.ownerId === req.user!.id);
    const projectIds = new Set(userProjects.map((p) => p.id));

    const userVisits = db.visits.filter((v) => projectIds.has(v.projectId));
    const userBuilds = db.builds
      .filter((b) => projectIds.has(b.projectId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const userDomains = db.domains.filter((d) => projectIds.has(d.projectId));

    // Build real 7-day visit buckets
    const buckets: Array<{ date: string; label: string; visits: number }> = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(today.getUTCDate() - i);
      const isoDate = d.toISOString().slice(0, 10);
      const label = isoDate.slice(5);
      const visitsCount = userVisits.filter((v) => v.timestamp.startsWith(isoDate)).length;
      buckets.push({ date: isoDate, label, visits: visitsCount });
    }

    const publishedCount = userProjects.filter((p) => p.publishedVersion !== null).length;
    const errorCount = userProjects.filter((p) => p.status === 'error').length;
    const buildingCount = userProjects.filter((p) => p.status === 'building').length;

    res.json({
      stats: {
        totalProjects: userProjects.length,
        publishedCount,
        errorCount,
        buildingCount,
        totalVisits: userVisits.length,
        totalBuilds: userBuilds.length,
        customDomainsCount: userDomains.length,
      },
      visitSeries: buckets,
      recentBuilds: userBuilds.slice(0, 25).map((b) => ({
        ...b,
        projectName: userProjects.find((p) => p.id === b.projectId)?.name || 'Project',
      })),
      projects: userProjects
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .map(toProjectSummary),
      domains: userDomains.map((d) => {
        const proj = userProjects.find((p) => p.id === d.projectId);
        return {
          ...d,
          projectName: proj?.name || 'Project',
          projectSlug: proj?.slug || '',
          expectedSubdomain: proj ? getSubdomainHost(proj.slug) : '',
        };
      }),
    });
  });

  app.get('/api/projects', requireAuth, (req: AuthRequest, res: Response) => {
    const db = getDb();
    const list = db.projects
      .filter((p) => p.ownerId === req.user!.id)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(toProjectSummary);
    res.json({ projects: list });
  });

  const writeSse = (res: Response, event: string, data: unknown): void => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // ---------- Streaming AI Project Generation with Self-Healing Auto-Repair ----------
  app.post('/api/projects/generate-stream', requireAuth, async (req: AuthRequest, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    const stack = normalizeStack(req.body?.stack);
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';

    if (prompt.length < 6) {
      res.status(400).json({ error: lang === 'ar' ? 'يرجى كتابة وصف واضح للمشروع.' : 'Please describe the project you want to build.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(': keepalive\n\n');
      }
    }, 8000);

    try {
      const generated = await generateProjectFromPrompt({
        prompt,
        stack,
        lang,
        onProgress: (ev) => writeSse(res, 'progress', ev),
      });

      const db = getDb();
      const now = new Date().toISOString();
      const slug = makeUniqueSlug(generated.slug || generated.name);

      const project: ProjectRecord = {
        id: createId('prj'),
        ownerId: req.user!.id,
        name: generated.name.slice(0, 80),
        slug,
        description: generated.description.slice(0, 260),
        stack,
        status: 'building',
        activeVersion: 0,
        publishedVersion: null,
        lastPublishedAt: null,
        createdAt: now,
        updatedAt: now,
        files: generated.files,
        assets: [],
        chatHistory: [
          {
            id: createId('msg'),
            role: 'user',
            content: prompt,
            createdAt: now,
          },
          {
            id: createId('msg'),
            role: 'assistant',
            content: generated.summary,
            createdAt: now,
            changedFiles: Object.keys(generated.files),
          },
        ],
        lastErrorSummary: null,
      };

      db.projects.push(project);
      addRevision(project, lang === 'ar' ? 'الإنشاء الأولي بالذكاء الاصطناعي' : 'Initial AI generation', 'initial');
      syncProjectFilesToDisk(project.id, project.files);

      writeSse(res, 'progress', {
        stage: 'building',
        message: lang === 'ar' ? 'تجميع الملفات والتحقق من الأخطاء...' : 'Compiling bundle & checking diagnostics...',
      });

      let buildRes = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });

      // Self-healing auto-repair pass if first build has errors
      if (buildRes.status === 'failed' && process.env.GEMINI_API_KEY) {
        writeSse(res, 'progress', {
          stage: 'autofixing',
          message: lang === 'ar' ? 'رصد أخطاء بناء — جاري الإصلاح التلقائي...' : 'Build issues detected — auto-repairing...',
        });
        try {
          const repair = await fixBuildErrorsWithAI({
            diagnostics: buildRes.diagnostics,
            files: project.files,
            stack: project.stack,
            lang,
          });
          for (const [k, v] of Object.entries(repair.updatedFiles)) {
            const safePath = normalizeSafeRelativePath(k);
            if (safePath) project.files[safePath] = v;
          }
          addRevision(project, lang === 'ar' ? 'إصلاح تلقائي بعد الإنشاء' : 'Auto-repair after generation', 'autofix');
          syncProjectFilesToDisk(project.id, project.files);
          buildRes = await runSandboxedBuild({
            projectId: project.id,
            projectName: project.name,
            stack: project.stack,
            files: project.files,
            assets: project.assets,
          });
        } catch {
          // Retain original diagnostics if repair fails
        }
      }

      const buildRec = addBuildRecord(project, buildRes, 'manual', 'Initial streaming build');
      project.status = buildRes.status === 'success' ? 'draft' : 'error';
      project.lastErrorSummary =
        buildRes.status === 'failed' ? buildRes.diagnostics[0]?.message || 'Build failed' : null;
      const lastMsg = project.chatHistory[project.chatHistory.length - 1];
      if (lastMsg) lastMsg.buildStatus = buildRes.status;
      saveDb();

      writeSse(res, 'done', {
        project: { ...project, summary: toProjectSummary(project) },
        build: buildRec,
        previewHtml: buildRes.previewHtml,
        pages: buildRes.pages,
      });
    } catch (err) {
      console.error('generate-stream error:', err);
      writeSse(res, 'error', { error: getSafeErrorMessage(err) });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  });

  // ---------- Streaming Incremental Chat Edit ----------
  app.post('/api/projects/:id/chat-stream', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const instruction = String(req.body?.message || '').trim();
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    if (!instruction) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(': keepalive\n\n');
      }
    }, 8000);

    try {
      const result = await editProjectWithChat({
        instruction,
        stack: project.stack,
        files: project.files,
        chatHistory: project.chatHistory,
        lang,
        onProgress: (ev) => writeSse(res, 'progress', ev),
      });

      const changedFiles: string[] = [];
      for (const [k, v] of Object.entries(result.updatedFiles)) {
        const safePath = normalizeSafeRelativePath(k);
        if (!safePath) continue;
        project.files[safePath] = v;
        changedFiles.push(safePath);
      }
      for (const delPath of result.deletedFiles) {
        const safePath = normalizeSafeRelativePath(delPath);
        if (safePath && Object.prototype.hasOwnProperty.call(project.files, safePath)) {
          delete project.files[safePath];
          changedFiles.push(safePath);
        }
      }

      const now = new Date().toISOString();
      project.updatedAt = now;
      const rev = addRevision(project, instruction.slice(0, 80), 'ai');
      syncProjectFilesToDisk(project.id, project.files);

      writeSse(res, 'progress', {
        stage: 'building',
        message: lang === 'ar' ? 'إعادة بناء المعاينة...' : 'Rebuilding preview...',
      });

      let buildRes = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });

      if (buildRes.status === 'failed' && process.env.GEMINI_API_KEY) {
        writeSse(res, 'progress', {
          stage: 'autofixing',
          message: lang === 'ar' ? 'إصلاح تلقائي لخطأ البناء...' : 'Auto-fixing build error...',
        });
        try {
          const repair = await fixBuildErrorsWithAI({
            diagnostics: buildRes.diagnostics,
            files: project.files,
            stack: project.stack,
            lang,
          });
          for (const [k, v] of Object.entries(repair.updatedFiles)) {
            const safePath = normalizeSafeRelativePath(k);
            if (!safePath) continue;
            project.files[safePath] = v;
            if (!changedFiles.includes(safePath)) changedFiles.push(safePath);
          }
          syncProjectFilesToDisk(project.id, project.files);
          buildRes = await runSandboxedBuild({
            projectId: project.id,
            projectName: project.name,
            stack: project.stack,
            files: project.files,
            assets: project.assets,
          });
        } catch {
          // Keep diagnostics
        }
      }

      const buildRec = addBuildRecord(project, buildRes, 'ai-edit', instruction.slice(0, 80));
      project.status =
        buildRes.status === 'failed'
          ? 'error'
          : project.publishedVersion !== null
            ? 'published'
            : 'draft';
      project.lastErrorSummary =
        buildRes.status === 'failed' ? buildRes.diagnostics[0]?.message || 'Build failed' : null;

      project.chatHistory.push(
        { id: createId('msg'), role: 'user', content: instruction, createdAt: now },
        {
          id: createId('msg'),
          role: 'assistant',
          content: result.summary,
          createdAt: new Date().toISOString(),
          changedFiles,
          buildStatus: buildRes.status,
        }
      );
      saveDb();

      writeSse(res, 'done', {
        files: project.files,
        chatHistory: project.chatHistory,
        revision: {
          id: rev.id,
          version: rev.version,
          summary: rev.summary,
          source: rev.source,
          createdAt: rev.createdAt,
          fileCount: Object.keys(rev.files).length,
        },
        build: buildRec,
        previewHtml: buildRes.previewHtml,
        pages: buildRes.pages,
        diagnostics: buildRes.diagnostics,
        status: project.status,
      });
    } catch (err) {
      console.error('chat-stream error:', err);
      writeSse(res, 'error', { error: getSafeErrorMessage(err) });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  });

  // ---------- Ephemeral Debounced Live Preview (No revision spam) ----------
  app.post('/api/projects/:id/preview-live', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const rawFiles = req.body?.files;
    if (!rawFiles || typeof rawFiles !== 'object') {
      res.status(400).json({ error: 'Files map is required.' });
      return;
    }
    const sanitized: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawFiles)) {
      const safePath = normalizeSafeRelativePath(k);
      if (safePath && typeof v === 'string') {
        sanitized[safePath] = v;
      }
    }
    const activePage = typeof req.body?.activePage === 'string' ? req.body.activePage : undefined;
    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: sanitized,
      assets: project.assets,
      activePage,
    });
    res.json({
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      diagnostics: buildRes.diagnostics,
      durationMs: buildRes.durationMs,
      status: buildRes.status,
    });
  });

  app.post('/api/projects/generate', requireAuth, async (req: AuthRequest, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim();
    const stack = normalizeStack(req.body?.stack);
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';

    if (prompt.length < 6) {
      res.status(400).json({ error: lang === 'ar' ? 'يرجى كتابة وصف واضح للمشروع.' : 'Please describe the project you want to build.' });
      return;
    }

    try {
      const generated = await generateProjectFromPrompt({ prompt, stack, lang });
      const db = getDb();
      const now = new Date().toISOString();
      const slug = makeUniqueSlug(generated.slug || generated.name);

      const project: ProjectRecord = {
        id: createId('prj'),
        ownerId: req.user!.id,
        name: generated.name.slice(0, 80),
        slug,
        description: generated.description.slice(0, 260),
        stack,
        status: 'building',
        activeVersion: 0,
        publishedVersion: null,
        lastPublishedAt: null,
        createdAt: now,
        updatedAt: now,
        files: generated.files,
        assets: [],
        chatHistory: [
          {
            id: createId('msg'),
            role: 'user',
            content: prompt,
            createdAt: now,
          },
          {
            id: createId('msg'),
            role: 'assistant',
            content: generated.summary,
            createdAt: now,
            changedFiles: Object.keys(generated.files),
          },
        ],
        lastErrorSummary: null,
      };

      db.projects.push(project);
      addRevision(project, lang === 'ar' ? 'الإنشاء الأولي بالذكاء الاصطناعي' : 'Initial AI generation', 'initial');
      syncProjectFilesToDisk(project.id, project.files);

      const buildRes = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });

      const buildRec = addBuildRecord(project, buildRes, 'manual', 'Initial build');
      project.status = buildRes.status === 'success' ? 'draft' : 'error';
      project.lastErrorSummary =
        buildRes.status === 'failed'
          ? buildRes.diagnostics[0]?.message || 'Build failed'
          : null;
      const lastMsg = project.chatHistory[project.chatHistory.length - 1];
      if (lastMsg) lastMsg.buildStatus = buildRes.status;

      saveDb();

      res.status(201).json({
        project: {
          ...project,
          summary: toProjectSummary(project),
        },
        build: buildRec,
        previewHtml: buildRes.previewHtml,
        pages: buildRes.pages,
      });
    } catch (err) {
      res.status(502).json({ error: getSafeErrorMessage(err) });
    }
  });

  app.post('/api/projects/from-template', requireAuth, async (req: AuthRequest, res: Response) => {
    const templateId = String(req.body?.templateId || '');
    const customName = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : null;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const tpl = STARTER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: createId('prj'),
      ownerId: req.user!.id,
      name: customName || (lang === 'ar' ? tpl.titleAr : tpl.titleEn),
      slug: makeUniqueSlug(tpl.slugBase),
      description: lang === 'ar' ? tpl.descriptionAr : tpl.descriptionEn,
      stack: tpl.stack,
      status: 'draft',
      activeVersion: 0,
      publishedVersion: null,
      lastPublishedAt: null,
      createdAt: now,
      updatedAt: now,
      files: { ...tpl.files },
      assets: [],
      chatHistory: [
        {
          id: createId('msg'),
          role: 'assistant',
          content: lang === 'ar'
            ? `تم إنشاء المشروع من قالب "${tpl.titleAr}". يمكنك تعديل أي ملف يدوياً أو مراسلتي هنا لتطوير الميزات.`
            : `Created project from template "${tpl.titleEn}". Edit any file manually or chat here to iterate.`,
          createdAt: now,
          changedFiles: Object.keys(tpl.files),
        },
      ],
      lastErrorSummary: null,
    };

    db.projects.push(project);
    addRevision(project, `Template: ${tpl.id}`, 'initial');
    syncProjectFilesToDisk(project.id, project.files);

    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });
    const buildRec = addBuildRecord(project, buildRes, 'manual', 'Template initial build');
    project.status = buildRes.status === 'success' ? 'draft' : 'error';
    saveDb();

    res.status(201).json({
      project: { ...project, summary: toProjectSummary(project) },
      build: buildRec,
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
    });
  });

  app.post('/api/projects/import-github', requireAuth, async (req: AuthRequest, res: Response) => {
    const repoUrl = String(req.body?.repoUrl || '').trim();
    try {
      const imported = await importPublicGitHubRepo(repoUrl);
      const db = getDb();
      const now = new Date().toISOString();
      const project: ProjectRecord = {
        id: createId('prj'),
        ownerId: req.user!.id,
        name: imported.name.slice(0, 80),
        slug: makeUniqueSlug(imported.name),
        description: imported.description.slice(0, 260),
        stack: imported.stack,
        status: 'draft',
        activeVersion: 0,
        publishedVersion: null,
        lastPublishedAt: null,
        createdAt: now,
        updatedAt: now,
        files: imported.files,
        assets: [],
        chatHistory: [
          {
            id: createId('msg'),
            role: 'assistant',
            content: `Imported ${imported.importedCount} file(s) from GitHub${imported.skippedCount ? ` (${imported.skippedCount} skipped)` : ''}.`,
            createdAt: now,
            changedFiles: Object.keys(imported.files),
          },
        ],
        lastErrorSummary: null,
      };
      db.projects.push(project);
      addRevision(project, `Imported from ${repoUrl}`, 'import');
      syncProjectFilesToDisk(project.id, project.files);

      const buildRes = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });
      const buildRec = addBuildRecord(project, buildRes, 'manual', 'GitHub import build');
      project.status = buildRes.status === 'success' ? 'draft' : 'error';
      project.lastErrorSummary =
        buildRes.status === 'failed'
          ? buildRes.diagnostics[0]?.message || 'Build failed'
          : null;
      saveDb();

      res.status(201).json({
        project: { ...project, summary: toProjectSummary(project) },
        build: buildRec,
        previewHtml: buildRes.previewHtml,
        pages: buildRes.pages,
      });
    } catch (err) {
      res.status(400).json({ error: getSafeErrorMessage(err) });
    }
  });

  app.get('/api/projects/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const db = getDb();
    const revisions = db.revisions
      .filter((r) => r.projectId === project.id)
      .sort((a, b) => b.version - a.version)
      .map((r) => ({
        id: r.id,
        version: r.version,
        summary: r.summary,
        source: r.source,
        createdAt: r.createdAt,
        fileCount: Object.keys(r.files).length,
      }));
    const builds = db.builds
      .filter((b) => b.projectId === project.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const deployments = db.deployments
      .filter((d) => d.projectId === project.id)
      .sort((a, b) => b.version - a.version);
    const domains = db.domains.filter((d) => d.projectId === project.id);

    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });

    res.json({
      project: { ...project, summary: toProjectSummary(project) },
      revisions,
      builds,
      deployments,
      domains,
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      latestDiagnostics: buildRes.diagnostics,
    });
  });

  app.patch('/api/projects/:id/rename', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    project.name = name;
    if (typeof req.body?.description === 'string') {
      project.description = req.body.description.trim().slice(0, 260);
    }
    project.updatedAt = new Date().toISOString();
    saveDb();
    res.json({ summary: toProjectSummary(project) });
  });

  app.post('/api/projects/:id/clone', requireAuth, (req: AuthRequest, res: Response) => {
    const source = findOwnedProject(req, String(req.params.id));
    if (!source) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    const cloneId = createId('prj');
    const clonedAssets: ProjectAsset[] = [];

    if (source.assets.length > 0) {
      const srcDir = getProjectAssetsDir(source.id);
      const dstDir = getProjectAssetsDir(cloneId);
      for (const asset of source.assets) {
        const srcFile = resolveInside(srcDir, asset.filename);
        const dstFile = resolveInside(dstDir, asset.filename);
        if (srcFile && dstFile && fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, dstFile);
          clonedAssets.push({
            ...asset,
            id: createId('ast'),
            url: `/api/projects/${cloneId}/assets/${encodeURIComponent(asset.filename)}`,
          });
        }
      }
    }

    const cloned: ProjectRecord = {
      id: cloneId,
      ownerId: req.user!.id,
      name: `${source.name} (نسخة)`.slice(0, 80),
      slug: makeUniqueSlug(`${source.slug}-copy`),
      description: source.description,
      stack: source.stack,
      status: 'draft',
      activeVersion: 0,
      publishedVersion: null,
      lastPublishedAt: null,
      createdAt: now,
      updatedAt: now,
      files: { ...source.files },
      assets: clonedAssets,
      chatHistory: [],
      lastErrorSummary: null,
    };

    db.projects.push(cloned);
    addRevision(cloned, `Cloned from ${source.name}`, 'initial');
    syncProjectFilesToDisk(cloned.id, cloned.files);
    saveDb();
    res.status(201).json({ summary: toProjectSummary(cloned) });
  });

  app.delete('/api/projects/:id', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const db = getDb();
    removeProjectDiskData(project.id, project.slug);
    db.projects = db.projects.filter((p) => p.id !== project.id);
    db.revisions = db.revisions.filter((r) => r.projectId !== project.id);
    db.builds = db.builds.filter((b) => b.projectId !== project.id);
    db.deployments = db.deployments.filter((d) => d.projectId !== project.id);
    db.domains = db.domains.filter((d) => d.projectId !== project.id);
    db.visits = db.visits.filter((v) => v.projectId !== project.id);
    saveDb();
    res.json({ ok: true });
  });

  // ---------- Save Manual Code Edits ----------
  app.put('/api/projects/:id/files', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const rawFiles = req.body?.files;
    if (!rawFiles || typeof rawFiles !== 'object') {
      res.status(400).json({ error: 'Files map is required.' });
      return;
    }

    const sanitized: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawFiles)) {
      const safePath = normalizeSafeRelativePath(k);
      if (!safePath || typeof v !== 'string') continue;
      if (Buffer.byteLength(v, 'utf8') > 512 * 1024) {
        res.status(400).json({ error: `File "${safePath}" exceeds 512KB limit.` });
        return;
      }
      sanitized[safePath] = v;
    }

    if (Object.keys(sanitized).length === 0) {
      res.status(400).json({ error: 'At least one valid file is required.' });
      return;
    }

    project.files = sanitized;
    project.updatedAt = new Date().toISOString();
    const summaryLabel = typeof req.body?.summary === 'string' && req.body.summary.trim()
      ? req.body.summary.trim().slice(0, 120)
      : 'Manual code update';
    const rev = addRevision(project, summaryLabel, 'manual');
    syncProjectFilesToDisk(project.id, project.files);

    const activePage = typeof req.body?.activePage === 'string' ? req.body.activePage : undefined;
    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
      activePage,
    });
    project.status =
      buildRes.status === 'failed'
        ? 'error'
        : project.publishedVersion !== null
          ? 'published'
          : 'draft';
    project.lastErrorSummary =
      buildRes.status === 'failed'
        ? buildRes.diagnostics[0]?.message || 'Build failed'
        : null;
    saveDb();

    res.json({
      files: project.files,
      revision: {
        id: rev.id,
        version: rev.version,
        summary: rev.summary,
        source: rev.source,
        createdAt: rev.createdAt,
        fileCount: Object.keys(rev.files).length,
      },
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      diagnostics: buildRes.diagnostics,
      status: project.status,
      buildStatus: buildRes.status,
    });
  });

  // ---------- Iterative AI Chat Editing ----------
  app.post('/api/projects/:id/chat', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const instruction = String(req.body?.message || '').trim();
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    if (!instruction) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    try {
      const result = await editProjectWithChat({
        instruction,
        stack: project.stack,
        files: project.files,
        chatHistory: project.chatHistory,
        lang,
      });

      const changedFiles: string[] = [];
      for (const [k, v] of Object.entries(result.updatedFiles)) {
        const safePath = normalizeSafeRelativePath(k);
        if (!safePath) continue;
        project.files[safePath] = v;
        changedFiles.push(safePath);
      }
      for (const delPath of result.deletedFiles) {
        const safePath = normalizeSafeRelativePath(delPath);
        if (safePath && Object.prototype.hasOwnProperty.call(project.files, safePath)) {
          delete project.files[safePath];
          changedFiles.push(safePath);
        }
      }

      const now = new Date().toISOString();
      project.updatedAt = now;
      const rev = addRevision(project, instruction.slice(0, 80), 'ai');
      syncProjectFilesToDisk(project.id, project.files);

      const buildRes = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });
      const buildRec = addBuildRecord(project, buildRes, 'ai-edit', instruction.slice(0, 80));

      project.status =
        buildRes.status === 'failed'
          ? 'error'
          : project.publishedVersion !== null
            ? 'published'
            : 'draft';
      project.lastErrorSummary =
        buildRes.status === 'failed'
          ? buildRes.diagnostics[0]?.message || 'Build failed'
          : null;

      const userMsg: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        content: instruction,
        createdAt: now,
      };
      const aiMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        content: result.summary,
        createdAt: new Date().toISOString(),
        changedFiles,
        buildStatus: buildRes.status,
      };
      project.chatHistory.push(userMsg, aiMsg);
      saveDb();

      res.json({
        files: project.files,
        chatHistory: project.chatHistory,
        revision: {
          id: rev.id,
          version: rev.version,
          summary: rev.summary,
          source: rev.source,
          createdAt: rev.createdAt,
          fileCount: Object.keys(rev.files).length,
        },
        build: buildRec,
        previewHtml: buildRes.previewHtml,
        pages: buildRes.pages,
        diagnostics: buildRes.diagnostics,
        status: project.status,
      });
    } catch (err) {
      res.status(502).json({ error: getSafeErrorMessage(err) });
    }
  });

  // ---------- Auto-Fix Build Errors with AI ----------
  app.post('/api/projects/:id/autofix', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';

    const currentBuild = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });
    if (currentBuild.diagnostics.length === 0) {
      res.json({
        alreadyClean: true,
        files: project.files,
        previewHtml: currentBuild.previewHtml,
        diagnostics: [],
        message: lang === 'ar' ? 'لا توجد أخطاء برمجية حالياً.' : 'No build errors detected.',
      });
      return;
    }

    try {
      const fix = await fixBuildErrorsWithAI({
        diagnostics: currentBuild.diagnostics,
        files: project.files,
        stack: project.stack,
        lang,
      });
      const changed: string[] = [];
      for (const [k, v] of Object.entries(fix.updatedFiles)) {
        const safePath = normalizeSafeRelativePath(k);
        if (!safePath) continue;
        project.files[safePath] = v;
        changed.push(safePath);
      }
      addRevision(project, lang === 'ar' ? 'إصلاح تلقائي للأخطاء' : 'AI auto-fix build errors', 'autofix');
      syncProjectFilesToDisk(project.id, project.files);

      const rebuilt = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: project.files,
        assets: project.assets,
      });
      const buildRec = addBuildRecord(project, rebuilt, 'autofix', 'Auto-fix build');
      project.status =
        rebuilt.status === 'failed'
          ? 'error'
          : project.publishedVersion !== null
            ? 'published'
            : 'draft';
      project.lastErrorSummary =
        rebuilt.status === 'failed' ? rebuilt.diagnostics[0]?.message || 'Build failed' : null;
      project.updatedAt = new Date().toISOString();

      project.chatHistory.push({
        id: createId('msg'),
        role: 'assistant',
        content: fix.summary,
        createdAt: new Date().toISOString(),
        changedFiles: changed,
        buildStatus: rebuilt.status,
      });
      saveDb();

      res.json({
        files: project.files,
        chatHistory: project.chatHistory,
        build: buildRec,
        previewHtml: rebuilt.previewHtml,
        pages: rebuilt.pages,
        diagnostics: rebuilt.diagnostics,
        status: project.status,
        summary: fix.summary,
      });
    } catch (err) {
      res.status(502).json({ error: getSafeErrorMessage(err) });
    }
  });

  // ---------- Revision Restore ----------
  app.post('/api/projects/:id/revisions/:revId/restore', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const db = getDb();
    const rev = db.revisions.find(
      (r) => r.id === String(req.params.revId) && r.projectId === project.id
    );
    if (!rev) {
      res.status(404).json({ error: 'Revision not found.' });
      return;
    }
    project.files = { ...rev.files };
    project.updatedAt = new Date().toISOString();
    addRevision(project, `Restored v${rev.version}`, 'rollback');
    syncProjectFilesToDisk(project.id, project.files);

    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });
    const buildRec = addBuildRecord(project, buildRes, 'rollback', `Restored v${rev.version}`);
    project.status =
      buildRes.status === 'failed'
        ? 'error'
        : project.publishedVersion !== null
          ? 'published'
          : 'draft';
    saveDb();

    res.json({
      files: project.files,
      build: buildRec,
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      diagnostics: buildRes.diagnostics,
      status: project.status,
    });
  });

  // ---------- Real Asset Upload & Serving ----------
  app.post('/api/projects/:id/assets', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const originalName = String(req.body?.filename || '').trim();
    const mimeType = String(req.body?.mimeType || '').toLowerCase().trim();
    const base64Data = String(req.body?.dataBase64 || '').trim();

    if (!originalName || !ALLOWED_UPLOAD_MIME.has(mimeType) || !base64Data) {
      res.status(400).json({ error: 'Unsupported file type or missing file data.' });
      return;
    }

    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'File exceeds maximum allowed size (4MB).' });
      return;
    }

    const safeName = `${Date.now().toString(36)}_${sanitizeFilename(originalName)}`;
    const dir = getProjectAssetsDir(project.id);
    const fullPath = resolveInside(dir, safeName);
    if (!fullPath) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    fs.writeFileSync(fullPath, buffer);

    const asset: ProjectAsset = {
      id: createId('ast'),
      filename: safeName,
      originalName: originalName.slice(0, 120),
      mimeType,
      sizeBytes: buffer.length,
      createdAt: new Date().toISOString(),
      url: `/api/projects/${project.id}/assets/${encodeURIComponent(safeName)}`,
    };
    project.assets.push(asset);
    project.updatedAt = new Date().toISOString();
    saveDb();

    res.status(201).json({ asset, assets: project.assets });
  });

  app.get('/api/projects/:id/assets/:filename', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).send('Not found');
      return;
    }
    const safeFile = path.basename(String(req.params.filename || ''));
    const asset = project.assets.find((a) => a.filename === safeFile);
    if (!asset) {
      res.status(404).send('Asset not found');
      return;
    }
    const fullPath = resolveInside(getProjectAssetsDir(project.id), safeFile);
    if (!fullPath || !fs.existsSync(fullPath)) {
      res.status(404).send('Asset missing on disk');
      return;
    }
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (asset.mimeType === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    fs.createReadStream(fullPath).pipe(res);
  });

  app.delete('/api/projects/:id/assets/:assetId', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const asset = project.assets.find((a) => a.id === String(req.params.assetId));
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    const fullPath = resolveInside(getProjectAssetsDir(project.id), asset.filename);
    if (fullPath && fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
    project.assets = project.assets.filter((a) => a.id !== asset.id);
    project.updatedAt = new Date().toISOString();
    saveDb();
    res.json({ assets: project.assets });
  });

  // ---------- Preview Specific Page ----------
  app.post('/api/projects/:id/preview', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const activePage = typeof req.body?.page === 'string' ? req.body.page : undefined;
    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
      activePage,
    });
    res.json({
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      diagnostics: buildRes.diagnostics,
      status: buildRes.status,
    });
  });

  // ---------- Manual Build ----------
  app.post('/api/projects/:id/build', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });
    const buildRec = addBuildRecord(project, buildRes, 'manual', 'Manual build check');
    project.status =
      buildRes.status === 'failed'
        ? 'error'
        : project.publishedVersion !== null
          ? 'published'
          : 'draft';
    project.lastErrorSummary =
      buildRes.status === 'failed' ? buildRes.diagnostics[0]?.message || 'Build failed' : null;
    project.updatedAt = new Date().toISOString();
    saveDb();

    res.json({
      build: buildRec,
      previewHtml: buildRes.previewHtml,
      pages: buildRes.pages,
      diagnostics: buildRes.diagnostics,
      status: project.status,
    });
  });

  // ---------- One-Click Publish Project ----------
  app.post('/api/projects/:id/publish', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const requestedSlug = typeof req.body?.slug === 'string' && req.body.slug.trim()
      ? req.body.slug.toLowerCase().trim()
      : project.slug;

    if (requestedSlug !== project.slug) {
      const check = isSlugAvailable(requestedSlug, project.id);
      if (!check.available) {
        res.status(409).json({
          error: `Subdomain "${requestedSlug}" is unavailable (${check.reason}).`,
          reason: check.reason,
        });
        return;
      }
      project.slug = requestedSlug;
    }

    const autoFix = Boolean(req.body?.autoFix);
    project.status = 'building';
    saveDb();

    let buildRes = await runSandboxedBuild({
      projectId: project.id,
      projectName: project.name,
      stack: project.stack,
      files: project.files,
      assets: project.assets,
    });

    if (buildRes.status === 'failed' && autoFix && process.env.GEMINI_API_KEY) {
      try {
        const fix = await fixBuildErrorsWithAI({
          diagnostics: buildRes.diagnostics,
          files: project.files,
          stack: project.stack,
          lang: req.body?.lang === 'en' ? 'en' : 'ar',
        });
        for (const [k, v] of Object.entries(fix.updatedFiles)) {
          const safePath = normalizeSafeRelativePath(k);
          if (safePath) project.files[safePath] = v;
        }
        addRevision(project, 'Auto-fixed before publish', 'autofix');
        syncProjectFilesToDisk(project.id, project.files);
        buildRes = await runSandboxedBuild({
          projectId: project.id,
          projectName: project.name,
          stack: project.stack,
          files: project.files,
          assets: project.assets,
        });
      } catch {
        // Keep original build failure diagnostics
      }
    }

    const buildRec = addBuildRecord(project, buildRes, 'publish', `Publish v${project.activeVersion}`);
    if (buildRes.status === 'failed') {
      project.status = 'error';
      project.lastErrorSummary = buildRes.diagnostics[0]?.message || 'Build failed';
      saveDb();
      res.status(422).json({
        error: 'Build failed before publishing.',
        build: buildRec,
        diagnostics: buildRes.diagnostics,
        previewHtml: buildRes.previewHtml,
      });
      return;
    }

    // Write real deployment bundle to disk
    const deployVersion = project.activeVersion;
    writeDeploymentToDisk(project.id, project.slug, deployVersion, buildRes.outputFiles, project.assets);

    const db = getDb();
    db.deployments.forEach((d) => {
      if (d.projectId === project.id) d.isActive = false;
    });

    const deployment: DeploymentRecord = {
      id: createId('dep'),
      projectId: project.id,
      slug: project.slug,
      version: deployVersion,
      buildId: buildRec.id,
      createdAt: new Date().toISOString(),
      bundleSizeBytes: buildRes.bundleSizeBytes,
      fileCount: buildRes.fileCount,
      entryFile: buildRes.entryFile,
      pages: buildRes.pages,
      isActive: true,
    };
    db.deployments.push(deployment);

    project.status = 'published';
    project.publishedVersion = deployVersion;
    project.lastPublishedAt = deployment.createdAt;
    project.lastErrorSummary = null;
    project.updatedAt = deployment.createdAt;
    saveDb();

    const origin = `${req.protocol}://${req.get('host')}`;
    const livePath = `/site/${project.slug}/`;

    res.json({
      deployment,
      build: buildRec,
      summary: toProjectSummary(project),
      livePath,
      liveUrl: `${origin}${livePath}`,
      subdomainHost: getSubdomainHost(project.slug),
      subdomainUrl: `https://${getSubdomainHost(project.slug)}`,
      deployments: db.deployments
        .filter((d) => d.projectId === project.id)
        .sort((a, b) => b.version - a.version),
    });
  });

  // ---------- Redeploy Previous Version ----------
  app.post('/api/projects/:id/redeploy/:version', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const targetVersion = Number(req.params.version);
    const db = getDb();
    const existingDep = db.deployments.find(
      (d) => d.projectId === project.id && d.version === targetVersion
    );
    if (!existingDep) {
      // Fallback: restore from matching revision snapshot and build
      const rev = db.revisions.find(
        (r) => r.projectId === project.id && r.version === targetVersion
      );
      if (!rev) {
        res.status(404).json({ error: 'Deployment version not found.' });
        return;
      }
      const rebuilt = await runSandboxedBuild({
        projectId: project.id,
        projectName: project.name,
        stack: project.stack,
        files: rev.files,
        assets: project.assets,
      });
      if (rebuilt.status === 'failed') {
        res.status(422).json({ error: 'Selected revision failed to build.', diagnostics: rebuilt.diagnostics });
        return;
      }
      writeDeploymentToDisk(project.id, project.slug, targetVersion, rebuilt.outputFiles, project.assets);
      db.deployments.forEach((d) => {
        if (d.projectId === project.id) d.isActive = false;
      });
      db.deployments.push({
        id: createId('dep'),
        projectId: project.id,
        slug: project.slug,
        version: targetVersion,
        buildId: addBuildRecord(project, rebuilt, 'rollback', `Redeploy v${targetVersion}`).id,
        createdAt: new Date().toISOString(),
        bundleSizeBytes: rebuilt.bundleSizeBytes,
        fileCount: rebuilt.fileCount,
        entryFile: rebuilt.entryFile,
        pages: rebuilt.pages,
        isActive: true,
      });
    } else {
      db.deployments.forEach((d) => {
        if (d.projectId === project.id) d.isActive = d.id === existingDep.id;
      });
    }

    project.publishedVersion = targetVersion;
    project.lastPublishedAt = new Date().toISOString();
    project.status = 'published';
    saveDb();

    res.json({
      summary: toProjectSummary(project),
      deployments: db.deployments
        .filter((d) => d.projectId === project.id)
        .sort((a, b) => b.version - a.version),
    });
  });

  // ---------- Download Full Project as ZIP ----------
  app.get('/api/projects/:id/download', requireAuth, async (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const zip = new JSZip();
    for (const [relPath, content] of Object.entries(project.files)) {
      zip.file(relPath, content);
    }
    const assetsDir = getProjectAssetsDir(project.id);
    for (const asset of project.assets) {
      const fullPath = resolveInside(assetsDir, asset.filename);
      if (fullPath && fs.existsSync(fullPath)) {
        zip.file(`assets/${asset.filename}`, fs.readFileSync(fullPath));
      }
    }
    zip.file(
      'README.md',
      `# ${project.name}\n\n${project.description}\n\nBuilt with **Madar Studio** (شبكة سيجينال — تطوير أحمد حافظ نورين إبراهيم).\nSubdomain: https://${getSubdomainHost(project.slug)}\n`
    );

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${project.slug}.zip"`);
    res.send(buffer);
  });

  // ---------- Update Project Subdomain ----------
  app.patch('/api/projects/:id/subdomain', requireAuth, (req: AuthRequest, res: Response) => {
    const project = findOwnedProject(req, String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const newSlug = String(req.body?.slug || '').toLowerCase().trim();
    const check = isSlugAvailable(newSlug, project.id);
    if (!check.available) {
      res.status(409).json({ error: `Subdomain unavailable (${check.reason}).`, reason: check.reason });
      return;
    }
    const oldSlug = project.slug;
    if (oldSlug !== newSlug) {
      const oldDir = resolveInside(DEPLOYMENTS_DIR, oldSlug);
      const newDir = resolveInside(DEPLOYMENTS_DIR, newSlug);
      if (oldDir && newDir && fs.existsSync(oldDir) && !fs.existsSync(newDir)) {
        fs.renameSync(oldDir, newDir);
      }
      const db = getDb();
      db.deployments.forEach((d) => {
        if (d.projectId === project.id) d.slug = newSlug;
      });
      project.slug = newSlug;
      project.updatedAt = new Date().toISOString();
      saveDb();
    }
    res.json({
      summary: toProjectSummary(project),
      subdomainHost: getSubdomainHost(project.slug),
      livePath: project.publishedVersion !== null ? `/site/${project.slug}/` : null,
    });
  });

  // ---------- Custom Domains & Real DNS Verification ----------
  app.get('/api/domains', requireAuth, (req: AuthRequest, res: Response) => {
    const db = getDb();
    const userProjects = db.projects.filter((p) => p.ownerId === req.user!.id);
    const projectIds = new Set(userProjects.map((p) => p.id));
    const domains = db.domains
      .filter((d) => projectIds.has(d.projectId))
      .map((d) => {
        const proj = userProjects.find((p) => p.id === d.projectId);
        return {
          ...d,
          projectName: proj?.name || 'Project',
          projectSlug: proj?.slug || '',
          expectedSubdomain: proj ? getSubdomainHost(proj.slug) : '',
        };
      });
    res.json({ domains, baseDomain: getBaseDomain() });
  });

  app.post('/api/domains', requireAuth, (req: AuthRequest, res: Response) => {
    const projectId = String(req.body?.projectId || '');
    const project = findOwnedProject(req, projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const hostname = String(req.body?.hostname || '')
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .trim();

    if (!isValidHostname(hostname)) {
      res.status(400).json({ error: 'Please enter a valid domain name (e.g. www.example.com).' });
      return;
    }
    const db = getDb();
    if (db.domains.some((d) => d.hostname.toLowerCase() === hostname)) {
      res.status(409).json({ error: 'This domain is already connected.' });
      return;
    }

    const domain: CustomDomainRecord = {
      id: createId('dom'),
      projectId: project.id,
      hostname,
      verificationToken: `madar-verify=${crypto.randomBytes(10).toString('hex')}`,
      status: 'pending_dns',
      sslStatus: 'awaiting_dns',
      lastCheckedAt: null,
      lastError: null,
      resolvedRecords: { cname: [], txt: [], a: [] },
      createdAt: new Date().toISOString(),
    };
    db.domains.push(domain);
    saveDb();

    res.status(201).json({
      domain: {
        ...domain,
        projectName: project.name,
        projectSlug: project.slug,
        expectedSubdomain: getSubdomainHost(project.slug),
      },
    });
  });

  app.post('/api/domains/:id/verify', requireAuth, async (req: AuthRequest, res: Response) => {
    const db = getDb();
    const domain = db.domains.find((d) => d.id === String(req.params.id));
    if (!domain) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    const project = findOwnedProject(req, domain.projectId);
    if (!project) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await verifyDomainDns(domain, getSubdomainHost(project.slug));
    saveDb();
    res.json({
      domain: {
        ...domain,
        projectName: project.name,
        projectSlug: project.slug,
        expectedSubdomain: getSubdomainHost(project.slug),
      },
    });
  });

  app.delete('/api/domains/:id', requireAuth, (req: AuthRequest, res: Response) => {
    const db = getDb();
    const domain = db.domains.find((d) => d.id === String(req.params.id));
    if (!domain) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    const project = findOwnedProject(req, domain.projectId);
    if (!project) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    db.domains = db.domains.filter((d) => d.id !== domain.id);
    saveDb();
    res.json({ ok: true });
  });

  // ---------- Frontend Serving (Vite dev middleware or built dist/) ----------
  if (!isVercel) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (!isVercel && isDirectRun) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Madar Studio server listening on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Madar Studio server:', err);
      process.exit(1);
    });
}
