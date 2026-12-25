import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as esbuild from 'esbuild';
import type { BuildDiagnostic, ProjectAsset, ProjectStack } from './types.ts';
import { getDeploymentDir, getProjectAssetsDir, resolveInside } from './store.ts';

const require = createRequire(import.meta.url);

// In-memory LRU build cache keyed by SHA-256 of source + assets + activePage
const BUILD_CACHE_MAX = 60;
const buildCache = new Map<string, BuildResult>();

const PREVIEW_RUNTIME_BRIDGE = `<script data-madar-bridge="1">
(function () {
  function send(level, args) {
    try {
      var text = Array.prototype.map.call(args, function (a) {
        if (a && typeof a === 'object') {
          if (a.message) return a.message;
          try { return JSON.stringify(a).slice(0, 400); } catch (e) { return String(a); }
        }
        return String(a);
      }).join(' ');
      window.parent.postMessage({ source: 'madar-preview', level: level, text: text.slice(0, 1200) }, '*');
    } catch (e) {}
  }
  ['log', 'warn', 'error'].forEach(function (lvl) {
    var orig = console[lvl];
    console[lvl] = function () {
      send(lvl, arguments);
      return orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function (ev) {
    send('runtime-error', [ev.message + (ev.lineno ? ' (line ' + ev.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    send('runtime-error', [ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason)]);
  });
})();
</script>`;

function injectPreviewBridge(html: string): string {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}\n${PREVIEW_RUNTIME_BRIDGE}`);
  }
  return `${PREVIEW_RUNTIME_BRIDGE}\n${html}`;
}

function computeBuildHash(params: {
  projectId: string;
  projectName: string;
  stack: ProjectStack;
  files: Record<string, string>;
  assets: ProjectAsset[];
  activePage?: string;
}): string {
  const hash = crypto.createHash('sha256');
  hash.update(params.projectId);
  hash.update('|');
  hash.update(params.projectName);
  hash.update('|');
  hash.update(params.stack);
  hash.update('|');
  hash.update(params.activePage || '');
  hash.update('|');
  const sortedKeys = Object.keys(params.files).sort();
  for (const k of sortedKeys) {
    hash.update(k);
    hash.update(':');
    hash.update(params.files[k]);
    hash.update(';');
  }
  for (const a of params.assets) {
    hash.update(a.id);
    hash.update(String(a.sizeBytes));
  }
  return hash.digest('hex');
}

const ALLOWED_BROWSER_PACKAGES = new Set([
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  'scheduler',
  'lucide-react',
]);

export interface BuildResult {
  status: 'success' | 'failed';
  durationMs: number;
  bundleSizeBytes: number;
  fileCount: number;
  logs: string[];
  diagnostics: BuildDiagnostic[];
  entryFile: string;
  pages: string[];
  outputFiles: Record<string, string>;
  previewHtml: string;
}

function isAllowedPackage(pkgName: string): boolean {
  if (ALLOWED_BROWSER_PACKAGES.has(pkgName)) return true;
  if (pkgName.startsWith('lucide-react/')) return true;
  return false;
}

function resolveVirtualImport(
  importer: string,
  specifier: string,
  files: Record<string, string>
): string | null {
  const baseDir = importer ? path.posix.dirname(importer) : '';
  const joined = path.posix.normalize(path.posix.join(baseDir, specifier)).replace(/^\/+/, '');
  const candidates = [
    joined,
    `${joined}.tsx`,
    `${joined}.ts`,
    `${joined}.jsx`,
    `${joined}.js`,
    `${joined}.css`,
    `${joined}/index.tsx`,
    `${joined}/index.ts`,
    `${joined}/index.jsx`,
    `${joined}/index.js`,
  ];
  for (const c of candidates) {
    if (Object.prototype.hasOwnProperty.call(files, c)) return c;
  }
  return null;
}

function getLoader(filePath: string): esbuild.Loader {
  if (filePath.endsWith('.tsx')) return 'tsx';
  if (filePath.endsWith('.ts')) return 'ts';
  if (filePath.endsWith('.jsx')) return 'jsx';
  if (filePath.endsWith('.css')) return 'css';
  if (filePath.endsWith('.json')) return 'json';
  return 'js';
}

function formatEsbuildError(err: unknown): BuildDiagnostic[] {
  const maybeErr = err as { errors?: Array<{ text: string; location?: { file?: string; line?: number; column?: number } | null }> };
  if (Array.isArray(maybeErr?.errors) && maybeErr.errors.length > 0) {
    return maybeErr.errors.map((e) => ({
      file: e.location?.file?.replace(/^virtual:/, '') || 'source',
      line: e.location?.line ?? 1,
      column: e.location?.column ?? 1,
      message: e.text,
      severity: 'error',
    }));
  }
  return [
    {
      file: 'build',
      line: 1,
      column: 1,
      message: err instanceof Error ? err.message : String(err),
      severity: 'error',
    },
  ];
}

function detectReactEntry(files: Record<string, string>): string | null {
  const preferred = [
    'src/main.tsx',
    'src/main.jsx',
    'src/index.tsx',
    'src/index.jsx',
    'src/App.tsx',
    'src/App.jsx',
    'app/page.tsx',
    'pages/index.tsx',
    'App.tsx',
    'App.jsx',
  ];
  for (const p of preferred) {
    if (Object.prototype.hasOwnProperty.call(files, p)) return p;
  }
  const anyTsx = Object.keys(files).find((k) => k.endsWith('.tsx') || k.endsWith('.jsx'));
  return anyTsx || null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function inlineHtmlForPreview(
  pageHtml: string,
  allFiles: Record<string, string>,
  assets: ProjectAsset[],
  projectId: string
): string {
  let html = pageHtml;

  // Replace local stylesheet links with inline <style>
  html = html.replace(
    /<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullMatch, href: string) => {
      if (/^(https?:|data:|\/\/)/i.test(href)) return fullMatch;
      const clean = href.replace(/^\.?\//, '').split('?')[0].split('#')[0];
      const css = allFiles[clean];
      if (css !== undefined) {
        return `<style data-source="${clean}">\n${css}\n</style>`;
      }
      return fullMatch;
    }
  );

  // Replace local script tags with inline <script>
  html = html.replace(
    /<script\s+[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (fullMatch, src: string) => {
      if (/^(https?:|data:|\/\/)/i.test(src)) return fullMatch;
      const clean = src.replace(/^\.?\//, '').split('?')[0].split('#')[0];
      const js = allFiles[clean];
      if (js !== undefined) {
        const safeJs = js.replace(/<\/script/gi, '<\\/script');
        return `<script data-source="${clean}">\n${safeJs}\n</script>`;
      }
      return fullMatch;
    }
  );

  // Replace local asset paths with data URLs or served asset endpoint for preview
  for (const asset of assets) {
    const assetPath = path.join(getProjectAssetsDir(projectId), asset.filename);
    let replacement = asset.url;
    try {
      if (asset.sizeBytes <= 250 * 1024 && fs.existsSync(assetPath)) {
        const b64 = fs.readFileSync(assetPath).toString('base64');
        replacement = `data:${asset.mimeType};base64,${b64}`;
      }
    } catch {
      replacement = asset.url;
    }
    const pattern = new RegExp(`(?:\\.?/?assets/)?${escapeRegExp(asset.filename)}`, 'g');
    html = html.replace(pattern, replacement);
  }

  return html;
}

function validateHtmlDiagnostics(files: Record<string, string>, assets: ProjectAsset[]): BuildDiagnostic[] {
  const diagnostics: BuildDiagnostic[] = [];
  const assetSet = new Set(assets.map((a) => a.filename));

  for (const [filePath, content] of Object.entries(files)) {
    if (!filePath.endsWith('.html')) continue;
    const cssLinks = [...content.matchAll(/<link[^>]*href=["']([^"']+)["'][^>]*>/gi)];
    for (const m of cssLinks) {
      const href = m[1];
      if (/^(https?:|data:|#|mailto:|tel:|\/\/)/i.test(href)) continue;
      const clean = href.replace(/^\.?\//, '').split('?')[0].split('#')[0];
      if (clean && !Object.prototype.hasOwnProperty.call(files, clean) && !assetSet.has(path.basename(clean))) {
        diagnostics.push({
          file: filePath,
          line: 1,
          column: 1,
          message: `Missing referenced file: ${clean}`,
          severity: 'warning',
        });
      }
    }
    const scriptLinks = [...content.matchAll(/<script[^>]*src=["']([^"']+)["'][^>]*>/gi)];
    for (const m of scriptLinks) {
      const src = m[1];
      if (/^(https?:|data:|\/\/)/i.test(src)) continue;
      const clean = src.replace(/^\.?\//, '').split('?')[0].split('#')[0];
      if (clean && !Object.prototype.hasOwnProperty.call(files, clean)) {
        diagnostics.push({
          file: filePath,
          line: 1,
          column: 1,
          message: `Missing script file: ${clean}`,
          severity: 'error',
        });
      }
    }
  }
  return diagnostics;
}

export async function runSandboxedBuild(params: {
  projectId: string;
  projectName: string;
  stack: ProjectStack;
  files: Record<string, string>;
  assets: ProjectAsset[];
  activePage?: string;
}): Promise<BuildResult> {
  const startedAt = Date.now();
  const cacheKey = computeBuildHash(params);
  const cached = buildCache.get(cacheKey);
  if (cached) {
    // Touch LRU order
    buildCache.delete(cacheKey);
    buildCache.set(cacheKey, cached);
    return {
      ...cached,
      durationMs: Math.max(1, Date.now() - startedAt),
      logs: [`[cache] Instant build hit (${cacheKey.slice(0, 8)})`, ...cached.logs],
    };
  }

  const logs: string[] = [];
  const diagnostics: BuildDiagnostic[] = [];
  const outputFiles: Record<string, string> = {};

  logs.push(`[build] Started build for "${params.projectName}" (${params.stack})`);
  const fileEntries = Object.entries(params.files);
  logs.push(`[build] Loaded ${fileEntries.length} source file(s) and ${params.assets.length} asset(s)`);

  if (fileEntries.length === 0) {
    return {
      status: 'failed',
      durationMs: Date.now() - startedAt,
      bundleSizeBytes: 0,
      fileCount: 0,
      logs: [...logs, '[error] Project contains no source files.'],
      diagnostics: [{ file: 'project', line: 1, column: 1, message: 'No source files to build', severity: 'error' }],
      entryFile: 'index.html',
      pages: [],
      outputFiles: {},
      previewHtml: '<!doctype html><html><body><p>Empty project</p></body></html>',
    };
  }

  const reactEntry = (params.stack === 'react-ts' || params.stack === 'nextjs-style')
    ? detectReactEntry(params.files)
    : (Object.prototype.hasOwnProperty.call(params.files, 'index.html') ? null : detectReactEntry(params.files));

  let entryFile = 'index.html';
  let pages: string[] = [];
  let previewHtml = '';

  if (reactEntry) {
    logs.push(`[esbuild] Detected component entry: ${reactEntry}`);
    const isAppComponent = !/createRoot\s*\(/.test(params.files[reactEntry] || '');
    const bootstrapSource = isAppComponent
      ? `import React from 'react';
import { createRoot } from 'react-dom/client';
import RootComponent from './${reactEntry}';
${Object.prototype.hasOwnProperty.call(params.files, 'src/styles.css') ? "import './src/styles.css';" : ''}
const mount = document.getElementById('root') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
createRoot(mount).render(React.createElement(RootComponent));`
      : params.files[reactEntry];

    const virtualEntryName = isAppComponent ? '__madar_entry__.tsx' : reactEntry;
    const virtualFiles: Record<string, string> = {
      ...params.files,
      ...(isAppComponent ? { [virtualEntryName]: bootstrapSource } : {}),
    };

    const sandboxPlugin: esbuild.Plugin = {
      name: 'madar-sandbox-virtual',
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (args.kind === 'entry-point') {
            return { path: virtualEntryName, namespace: 'madar-virtual' };
          }
          // Let allowed packages inside node_modules resolve their own internal files normally
          if (args.namespace !== 'madar-virtual') {
            return null;
          }
          if (args.path.startsWith('.') || args.path.startsWith('/')) {
            const resolved = resolveVirtualImport(args.importer, args.path, virtualFiles);
            if (!resolved) {
              return { errors: [{ text: `Cannot resolve import "${args.path}" from "${args.importer}"` }] };
            }
            return { path: resolved, namespace: 'madar-virtual' };
          }
          if (!isAllowedPackage(args.path)) {
            return {
              errors: [
                {
                  text: `Package "${args.path}" is not available in the isolated Madar sandbox (allowed: react, react-dom, lucide-react).`,
                },
              ],
            };
          }
          try {
            const resolvedPkg = require.resolve(args.path);
            return { path: resolvedPkg };
          } catch {
            return { errors: [{ text: `Failed to resolve allowed package "${args.path}"` }] };
          }
        });

        build.onLoad({ filter: /.*/, namespace: 'madar-virtual' }, (args) => {
          const content = virtualFiles[args.path];
          if (content === undefined) {
            return { errors: [{ text: `Virtual file not found: ${args.path}` }] };
          }
          return {
            contents: content,
            loader: getLoader(args.path),
          };
        });
      },
    };

    try {
      const built = await esbuild.build({
        entryPoints: [virtualEntryName],
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        target: ['es2020'],
        minify: true,
        outdir: 'out',
        entryNames: 'bundle',
        plugins: [sandboxPlugin],
        define: {
          'process.env.NODE_ENV': '"production"',
        },
        logLevel: 'silent',
      });

      let jsCode = '';
      let cssCode = '';
      for (const file of built.outputFiles || []) {
        if (file.path.endsWith('.js')) jsCode += file.text;
        if (file.path.endsWith('.css')) cssCode += file.text;
      }

      // Include any extra standalone css files not imported explicitly
      for (const [k, v] of Object.entries(params.files)) {
        if (k.endsWith('.css') && !cssCode.includes(v.trim().slice(0, 40))) {
          cssCode += `\n${v}`;
        }
      }

      outputFiles['bundle.js'] = jsCode;
      if (cssCode.trim()) outputFiles['bundle.css'] = cssCode;

      const htmlDoc = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.projectName)}</title>
  ${cssCode.trim() ? '<link rel="stylesheet" href="bundle.css" />' : ''}
</head>
<body>
  <div id="root"></div>
  <script src="bundle.js"></script>
</body>
</html>`;
      outputFiles['index.html'] = htmlDoc;
      pages = ['index.html'];
      entryFile = 'index.html';

      const safeJsForInline = jsCode.replace(/<\/script/gi, '<\\/script');
      previewHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.projectName)}</title>
  ${cssCode.trim() ? `<style>${cssCode}</style>` : ''}
</head>
<body>
  <div id="root"></div>
  <script>${safeJsForInline}</script>
</body>
</html>`;

      logs.push(`[esbuild] Bundled successfully (${Buffer.byteLength(jsCode, 'utf8')} bytes JS, ${Buffer.byteLength(cssCode, 'utf8')} bytes CSS)`);
    } catch (err) {
      const errs = formatEsbuildError(err);
      diagnostics.push(...errs);
      logs.push(...errs.map((e) => `[error] ${e.file}:${e.line}:${e.column} — ${e.message}`));
      return {
        status: 'failed',
        durationMs: Date.now() - startedAt,
        bundleSizeBytes: 0,
        fileCount: fileEntries.length,
        logs,
        diagnostics,
        entryFile,
        pages: [],
        outputFiles: {},
        previewHtml: buildErrorHtml(errs),
      };
    }
  } else {
    // HTML / CSS / JS multi-page validation & transform check
    const htmlDiagnostics = validateHtmlDiagnostics(params.files, params.assets);
    diagnostics.push(...htmlDiagnostics);
    for (const d of htmlDiagnostics) {
      logs.push(`[${d.severity}] ${d.file}: ${d.message}`);
    }

    for (const [filePath, content] of fileEntries) {
      if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
        try {
          await esbuild.transform(content, { loader: 'js', sourcefile: filePath });
          logs.push(`[check] JS verified: ${filePath}`);
        } catch (err) {
          const errs = formatEsbuildError(err);
          diagnostics.push(...errs);
          logs.push(...errs.map((e) => `[error] ${e.file}:${e.line}:${e.column} — ${e.message}`));
        }
      } else if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) {
        try {
          const transformed = await esbuild.transform(content, {
            loader: filePath.endsWith('.tsx') ? 'tsx' : 'ts',
            sourcefile: filePath,
          });
          outputFiles[filePath.replace(/\.tsx?$/, '.js')] = transformed.code;
          logs.push(`[check] Transpiled TS: ${filePath}`);
        } catch (err) {
          const errs = formatEsbuildError(err);
          diagnostics.push(...errs);
          logs.push(...errs.map((e) => `[error] ${e.file}:${e.line}:${e.column} — ${e.message}`));
        }
      } else if (filePath.endsWith('.json')) {
        try {
          JSON.parse(content);
          logs.push(`[check] JSON valid: ${filePath}`);
        } catch (err) {
          diagnostics.push({
            file: filePath,
            line: 1,
            column: 1,
            message: err instanceof Error ? err.message : 'Invalid JSON',
            severity: 'error',
          });
          logs.push(`[error] ${filePath}: Invalid JSON syntax`);
        }
      }
      outputFiles[filePath] = content;
    }

    pages = Object.keys(params.files).filter((k) => k.endsWith('.html')).sort((a, b) => {
      if (a === 'index.html') return -1;
      if (b === 'index.html') return 1;
      return a.localeCompare(b);
    });
    entryFile = pages[0] || 'index.html';

    const hasErrors = diagnostics.some((d) => d.severity === 'error');
    if (hasErrors) {
      return {
        status: 'failed',
        durationMs: Date.now() - startedAt,
        bundleSizeBytes: 0,
        fileCount: fileEntries.length,
        logs,
        diagnostics,
        entryFile,
        pages,
        outputFiles: {},
        previewHtml: buildErrorHtml(diagnostics.filter((d) => d.severity === 'error')),
      };
    }

    const previewTargetPage =
      params.activePage && params.files[params.activePage]
        ? params.activePage
        : entryFile;
    const rawHtml = params.files[previewTargetPage] || '<!doctype html><html><body><p>No index.html found</p></body></html>';
    previewHtml = inlineHtmlForPreview(rawHtml, params.files, params.assets, params.projectId);
    logs.push(`[build] Validated ${pages.length} HTML page(s) successfully`);
  }

  let bundleSizeBytes = 0;
  for (const content of Object.values(outputFiles)) {
    bundleSizeBytes += Buffer.byteLength(content, 'utf8');
  }
  const durationMs = Date.now() - startedAt;
  logs.push(`[done] Build completed in ${durationMs}ms · total bundle ${bundleSizeBytes} bytes`);

  const finalResult: BuildResult = {
    status: 'success',
    durationMs,
    bundleSizeBytes,
    fileCount: Object.keys(outputFiles).length,
    logs,
    diagnostics,
    entryFile,
    pages,
    outputFiles,
    previewHtml: injectPreviewBridge(previewHtml),
  };

  if (buildCache.size >= BUILD_CACHE_MAX) {
    const oldestKey = buildCache.keys().next().value;
    if (oldestKey) buildCache.delete(oldestKey);
  }
  buildCache.set(cacheKey, finalResult);

  return finalResult;
}

export function writeDeploymentToDisk(
  projectId: string,
  slug: string,
  version: number,
  outputFiles: Record<string, string>,
  assets: ProjectAsset[]
): string {
  const deployDir = getDeploymentDir(slug, version);
  fs.rmSync(deployDir, { recursive: true, force: true });
  fs.mkdirSync(deployDir, { recursive: true });

  for (const [relPath, content] of Object.entries(outputFiles)) {
    const target = resolveInside(deployDir, relPath.replace(/^\/+/, ''));
    if (!target) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }

  if (assets.length > 0) {
    const assetsSourceDir = getProjectAssetsDir(projectId);
    const assetsTargetDir = path.join(deployDir, 'assets');
    fs.mkdirSync(assetsTargetDir, { recursive: true });
    for (const asset of assets) {
      const src = resolveInside(assetsSourceDir, asset.filename);
      const dest = resolveInside(assetsTargetDir, asset.filename);
      if (src && dest && fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
    }
  }

  return deployDir;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildErrorHtml(errors: BuildDiagnostic[]): string {
  const items = errors
    .map(
      (e) =>
        `<li><strong>${escapeHtml(e.file)}:${e.line}:${e.column}</strong> — ${escapeHtml(e.message)}</li>`
    )
    .join('');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: #0b1020; color: #f8fafc; padding: 32px; }
  .box { max-width: 680px; margin: 0 auto; border: 1px solid #7f1d1d; background: #1c1015; border-radius: 10px; padding: 20px; }
  h2 { margin: 0 0 12px; color: #fca5a5; font-size: 18px; }
  ul { margin: 0; padding-inline-start: 20px; color: #fecaca; font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.7; }
</style>
</head>
<body>
  <div class="box">
    <h2>أخطاء في بناء المشروع</h2>
    <ul>${items}</ul>
  </div>
</body>
</html>`;
}
