import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import type { Request, Response, NextFunction } from 'express';
import {
  createId,
  getDb,
  getDeploymentDir,
  pruneVisitsCap,
  resolveInside,
  saveDb,
} from './store.ts';
import type { CustomDomainRecord, ProjectRecord } from './types.ts';

const BASE_DOMAIN = (process.env.MADAR_BASE_DOMAIN || 'madarstudio.app')
  .replace(/^https?:\/\//i, '')
  .replace(/\/.*$/, '')
  .trim() || 'madarstudio.app';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export function getSubdomainHost(slug: string): string {
  return `${slug.toLowerCase()}.${BASE_DOMAIN}`;
}

export function getBaseDomain(): string {
  return BASE_DOMAIN;
}

function detectDevice(ua: string): 'desktop' | 'mobile' | 'tablet' {
  const lower = ua.toLowerCase();
  if (/ipad|tablet/.test(lower)) return 'tablet';
  if (/mobi|android|iphone/.test(lower)) return 'mobile';
  return 'desktop';
}

function extractReferrerHost(refHeader: string | undefined): string {
  if (!refHeader) return 'direct';
  try {
    return new URL(refHeader).hostname || 'direct';
  } catch {
    return 'direct';
  }
}

function recordVisit(project: ProjectRecord, reqPath: string, req: Request): void {
  const db = getDb();
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const ref = typeof req.headers.referer === 'string' ? req.headers.referer : undefined;
  db.visits.push({
    id: createId('vis'),
    projectId: project.id,
    slug: project.slug,
    path: reqPath || '/',
    timestamp: new Date().toISOString(),
    device: detectDevice(ua),
    referrer: extractReferrerHost(ref),
  });
  pruneVisitsCap();
  saveDb();
}

export function serveDeployedSite(
  project: ProjectRecord,
  relativeSubPath: string,
  req: Request,
  res: Response
): boolean {
  if (project.publishedVersion === null) {
    return false;
  }
  const deployDir = getDeploymentDir(project.slug, project.publishedVersion);
  if (!fs.existsSync(deployDir)) {
    return false;
  }

  let cleanPath = decodeURIComponent(relativeSubPath || '').split('?')[0].replace(/^\/+/, '');
  if (!cleanPath || cleanPath.endsWith('/')) {
    cleanPath = `${cleanPath}index.html`;
  }

  let target = resolveInside(deployDir, cleanPath);
  if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // Fallback to index.html for SPA routes without extension
    if (!path.extname(cleanPath)) {
      target = resolveInside(deployDir, 'index.html');
    } else {
      return false;
    }
  }
  if (!target || !fs.existsSync(target)) {
    return false;
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';

  // Isolate hosted user site content strictly from Madar Studio parent origin
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; font-src 'self' data: https:; frame-ancestors 'self';"
  );

  if (ext === '.html' || ext === '.htm') {
    res.setHeader('Cache-Control', 'no-cache');
    recordVisit(project, `/${cleanPath === 'index.html' ? '' : cleanPath}`, req);
  } else {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  fs.createReadStream(target).pipe(res);
  return true;
}

export function createHostRoutingMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawHost = (
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0]
        : req.headers.host) || ''
    )
      .toLowerCase()
      .split(':')[0]
      .trim();

    if (!rawHost || req.path.startsWith('/api/') || req.path.startsWith('/site/')) {
      next();
      return;
    }

    const db = getDb();

    // 1. Check verified custom domain match
    const customDomain = db.domains.find(
      (d) => d.hostname.toLowerCase() === rawHost && d.status === 'verified'
    );
    if (customDomain) {
      const project = db.projects.find((p) => p.id === customDomain.projectId);
      if (project && serveDeployedSite(project, req.path, req, res)) {
        return;
      }
    }

    // 2. Check wildcard subdomain match (<slug>.madarstudio.app)
    const suffix = `.${BASE_DOMAIN.toLowerCase()}`;
    if (rawHost.endsWith(suffix)) {
      const slug = rawHost.slice(0, -suffix.length);
      if (slug && !slug.includes('.')) {
        const project = db.projects.find((p) => p.slug.toLowerCase() === slug);
        if (project && serveDeployedSite(project, req.path, req, res)) {
          return;
        }
      }
    }

    next();
  };
}

export function isValidHostname(hostname: string): boolean {
  const cleaned = hostname.toLowerCase().trim();
  if (cleaned.length < 4 || cleaned.length > 253) return false;
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(cleaned)) {
    return false;
  }
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(cleaned);
}

export async function verifyDomainDns(domain: CustomDomainRecord, expectedSubdomain: string): Promise<CustomDomainRecord> {
  const resolved = { cname: [] as string[], txt: [] as string[], a: [] as string[] };
  let txtVerified = false;
  let cnameMatched = false;
  let lastError: string | null = null;

  try {
    const txtRecords = await dns.resolveTxt(`_madar-verify.${domain.hostname}`);
    resolved.txt = txtRecords.map((parts) => parts.join(''));
    txtVerified = resolved.txt.some((val) => val.includes(domain.verificationToken));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code && code !== 'ENOTFOUND' && code !== 'ENODATA') {
      lastError = `TXT lookup error: ${code}`;
    }
  }

  try {
    const cnameRecords = await dns.resolveCname(domain.hostname);
    resolved.cname = cnameRecords;
    cnameMatched = cnameRecords.some((c) => c.toLowerCase().replace(/\.$/, '') === expectedSubdomain.toLowerCase());
  } catch {
    // Root domains often use A records rather than CNAME
  }

  try {
    const aRecords = await dns.resolve4(domain.hostname);
    resolved.a = aRecords;
  } catch {
    // Optional
  }

  domain.resolvedRecords = resolved;
  domain.lastCheckedAt = new Date().toISOString();

  if (txtVerified || cnameMatched) {
    domain.status = 'verified';
    domain.sslStatus = 'proxy_managed';
    domain.lastError = null;
  } else {
    domain.status = 'pending_dns';
    domain.sslStatus = 'awaiting_dns';
    domain.lastError =
      lastError ||
      'Required DNS verification records (TXT _madar-verify or CNAME) were not detected yet. Propagation can take up to 24 hours.';
  }

  return domain;
}
