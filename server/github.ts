import { normalizeSafeRelativePath } from './store.ts';
import type { ProjectStack } from './types.ts';

const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.scss', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.svg',
]);

const MAX_FILES = 45;
const MAX_SINGLE_FILE_BYTES = 200 * 1024;

function isTextFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  for (const ext of ALLOWED_TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function parseGitHubRepoUrl(rawUrl: string): { owner: string; repo: string; branch?: string } | null {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
    return null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(owner) || !/^[a-zA-Z0-9._-]{1,100}$/.test(repo)) {
    return null;
  }
  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3] && /^[a-zA-Z0-9._/-]{1,80}$/.test(segments[3])) {
    branch = segments.slice(3).join('/');
  }
  return { owner, repo, branch };
}

export async function importPublicGitHubRepo(rawUrl: string): Promise<{
  name: string;
  description: string;
  stack: ProjectStack;
  files: Record<string, string>;
  importedCount: number;
  skippedCount: number;
}> {
  const parsed = parseGitHubRepoUrl(rawUrl);
  if (!parsed) {
    throw new Error('Please provide a valid public GitHub repository URL (https://github.com/owner/repo).');
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MadarStudio-Importer/1.0',
  };

  const repoMetaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
    { headers }
  );
  if (!repoMetaRes.ok) {
    if (repoMetaRes.status === 404) {
      throw new Error('GitHub repository not found or is private.');
    }
    throw new Error(`GitHub API returned HTTP ${repoMetaRes.status}.`);
  }
  const repoMeta = (await repoMetaRes.json()) as {
    name?: string;
    description?: string | null;
    default_branch?: string;
  };
  const branch = parsed.branch || repoMeta.default_branch || 'main';

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers }
  );
  if (!treeRes.ok) {
    throw new Error(`Could not read repository tree on branch "${branch}".`);
  }
  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path: string; type: string; size?: number; sha?: string }>;
  };

  const entries = (treeData.tree || []).filter((item) => {
    if (item.type !== 'blob') return false;
    if (item.path.includes('node_modules/') || item.path.includes('dist/') || item.path.startsWith('.')) return false;
    if ((item.size || 0) > MAX_SINGLE_FILE_BYTES) return false;
    return isTextFile(item.path);
  });

  const selected = entries.slice(0, MAX_FILES);
  const skippedCount = Math.max(0, (treeData.tree || []).filter((t) => t.type === 'blob').length - selected.length);
  const files: Record<string, string> = {};

  for (const item of selected) {
    const safePath = normalizeSafeRelativePath(item.path);
    if (!safePath) continue;
    const contentRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${safePath
        .split('/')
        .map(encodeURIComponent)
        .join('/')}?ref=${encodeURIComponent(branch)}`,
      { headers }
    );
    if (!contentRes.ok) continue;
    const fileData = (await contentRes.json()) as { content?: string; encoding?: string };
    if (fileData.encoding === 'base64' && typeof fileData.content === 'string') {
      files[safePath] = Buffer.from(fileData.content.replace(/\n/g, ''), 'base64').toString('utf8');
    }
  }

  const importedCount = Object.keys(files).length;
  if (importedCount === 0) {
    throw new Error('No supported web source files (.html, .css, .js, .ts, .tsx) were found in this repository.');
  }

  const hasTsx = Object.keys(files).some((k) => k.endsWith('.tsx') || k.endsWith('.jsx'));
  const htmlCount = Object.keys(files).filter((k) => k.endsWith('.html')).length;
  const stack: ProjectStack = hasTsx ? 'react-ts' : htmlCount > 1 ? 'multipage' : 'html';

  return {
    name: repoMeta.name || parsed.repo,
    description: repoMeta.description || `Imported from github.com/${parsed.owner}/${parsed.repo}`,
    stack,
    files,
    importedCount,
    skippedCount,
  };
}
