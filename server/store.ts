import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DatabaseState } from './types.ts';

const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
export const DATA_ROOT = IS_VERCEL
  ? path.join('/tmp', 'madar-data')
  : path.resolve(process.cwd(), 'data');
export const DB_PATH = path.join(DATA_ROOT, 'madar-db.json');
export const PROJECTS_DIR = path.join(DATA_ROOT, 'projects');
export const DEPLOYMENTS_DIR = path.join(DATA_ROOT, 'deployments');

const RESERVED_SLUGS = new Set([
  'www', 'api', 'admin', 'app', 'mail', 'smtp', 'ftp', 'studio',
  'madar', 'madarstudio', 'cdn', 'static', 'assets', 'docs', 'status',
  'blog', 'help', 'support', 'auth', 'login', 'site', 'sites', 'dashboard',
  'preview', 'build', 'deploy', 'host', 'ns1', 'ns2',
]);

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function initStorageDirs(): void {
  ensureDir(DATA_ROOT);
  ensureDir(PROJECTS_DIR);
  ensureDir(DEPLOYMENTS_DIR);
}

function emptyDb(): DatabaseState {
  return {
    users: [],
    sessions: [],
    projects: [],
    revisions: [],
    builds: [],
    deployments: [],
    domains: [],
    visits: [],
  };
}

let cachedDb: DatabaseState | null = null;

export function getDb(): DatabaseState {
  if (cachedDb) return cachedDb;
  initStorageDirs();
  if (!fs.existsSync(DB_PATH)) {
    cachedDb = emptyDb();
    saveDb();
    return cachedDb;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    cachedDb = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      revisions: Array.isArray(parsed.revisions) ? parsed.revisions : [],
      builds: Array.isArray(parsed.builds) ? parsed.builds : [],
      deployments: Array.isArray(parsed.deployments) ? parsed.deployments : [],
      domains: Array.isArray(parsed.domains) ? parsed.domains : [],
      visits: Array.isArray(parsed.visits) ? parsed.visits : [],
    };
    return cachedDb;
  } catch {
    cachedDb = emptyDb();
    return cachedDb;
  }
}

export function saveDb(): void {
  if (!cachedDb) return;
  initStorageDirs();
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  if (cleaned.length >= 3) return cleaned;
  return `app-${crypto.randomBytes(3).toString('hex')}`;
}

export function validateSlugFormat(slug: string): { valid: boolean; reason?: string } {
  const normalized = slug.toLowerCase().trim();
  if (normalized.length < 3 || normalized.length > 40) {
    return { valid: false, reason: 'length' };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(normalized)) {
    return { valid: false, reason: 'format' };
  }
  if (RESERVED_SLUGS.has(normalized)) {
    return { valid: false, reason: 'reserved' };
  }
  return { valid: true };
}

export function isSlugAvailable(slug: string, excludeProjectId?: string): { available: boolean; reason?: string } {
  const normalized = slug.toLowerCase().trim();
  const fmt = validateSlugFormat(normalized);
  if (!fmt.valid) return { available: false, reason: fmt.reason };
  const db = getDb();
  const conflict = db.projects.find(
    (p) => p.slug.toLowerCase() === normalized && p.id !== excludeProjectId
  );
  if (conflict) return { available: false, reason: 'taken' };
  return { available: true };
}

export function normalizeSafeRelativePath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('\0') || cleaned.length > 180) return null;
  const parts = cleaned.split('/');
  const safeParts: string[] = [];
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
    if (!/^[a-zA-Z0-9._-]+$/.test(part)) return null;
    safeParts.push(part);
  }
  return safeParts.join('/');
}

export function resolveInside(baseDir: string, relativePath: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function getProjectAssetsDir(projectId: string): string {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(PROJECTS_DIR, safeId, 'assets');
  ensureDir(dir);
  return dir;
}

export function getProjectFilesDiskDir(projectId: string): string {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(PROJECTS_DIR, safeId, 'files');
  ensureDir(dir);
  return dir;
}

export function syncProjectFilesToDisk(projectId: string, files: Record<string, string>): void {
  const baseDir = getProjectFilesDiskDir(projectId);
  fs.rmSync(baseDir, { recursive: true, force: true });
  ensureDir(baseDir);
  for (const [relPath, content] of Object.entries(files)) {
    const safeRel = normalizeSafeRelativePath(relPath);
    if (!safeRel) continue;
    const fullPath = resolveInside(baseDir, safeRel);
    if (!fullPath) continue;
    ensureDir(path.dirname(fullPath));
    fs.writeFileSync(fullPath, content, 'utf8');
  }
}

export function getDeploymentDir(slug: string, version: number): string {
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const dir = path.join(DEPLOYMENTS_DIR, safeSlug, `v${version}`);
  ensureDir(dir);
  return dir;
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 80) || `asset_${Date.now()}`;
}

export function removeProjectDiskData(projectId: string, slug: string): void {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
  const projectPath = resolveInside(PROJECTS_DIR, safeId);
  if (projectPath && fs.existsSync(projectPath)) {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const deployPath = resolveInside(DEPLOYMENTS_DIR, safeSlug);
  if (deployPath && fs.existsSync(deployPath)) {
    fs.rmSync(deployPath, { recursive: true, force: true });
  }
}

export function pruneVisitsCap(): void {
  const db = getDb();
  if (db.visits.length > 5000) {
    db.visits = db.visits.slice(-5000);
  }
}
