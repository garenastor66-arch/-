import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import type { BuildRecord, DeploymentRecord, Lang, ProjectSummary } from '../types';
import { apiRequest } from '../api';
import { t } from '../i18n';

interface PublishModalProps {
  lang: Lang;
  projectId: string;
  currentSlug: string;
  currentLivePath: string | null;
  baseDomain: string;
  deployments: DeploymentRecord[];
  onClose: () => void;
  onPublished: (payload: {
    summary: ProjectSummary;
    build: BuildRecord;
    deployments: DeploymentRecord[];
    liveUrl: string;
  }) => void;
  onRedeployed: (summary: ProjectSummary, deployments: DeploymentRecord[]) => void;
}

export function PublishModal({
  lang,
  projectId,
  currentSlug,
  currentLivePath,
  baseDomain,
  deployments,
  onClose,
  onPublished,
  onRedeployed,
}: PublishModalProps) {
  const dict = t(lang);
  const [slug, setSlug] = useState(currentSlug);
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<{
    available: boolean;
    reason?: string | null;
  } | null>({ available: true });
  const [autoFix, setAutoFix] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [redeployingVer, setRedeployingVer] = useState<number | null>(null);
  const [lastBuild, setLastBuild] = useState<BuildRecord | null>(null);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(
    currentLivePath ? `${window.location.origin}${currentLivePath}` : null
  );
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const cleaned = slug.toLowerCase().trim();
    if (!cleaned) {
      setAvailability(null);
      return;
    }
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const res = await apiRequest<{ available: boolean; reason: string | null }>(
          `/api/domains/check?slug=${encodeURIComponent(cleaned)}&excludeProjectId=${encodeURIComponent(projectId)}`
        );
        setAvailability({ available: res.available, reason: res.reason });
      } catch {
        setAvailability(null);
      } finally {
        setChecking(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [slug, projectId]);

  const handlePublish = async () => {
    setError(null);
    setPublishing(true);
    try {
      const res = await apiRequest<{
        deployment: DeploymentRecord;
        build: BuildRecord;
        summary: ProjectSummary;
        liveUrl: string;
        deployments: DeploymentRecord[];
      }>(`/api/projects/${encodeURIComponent(projectId)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ slug: slug.toLowerCase().trim(), autoFix, lang }),
      });
      setLastBuild(res.build);
      setPublishedUrl(res.liveUrl);
      onPublished({
        summary: res.summary,
        build: res.build,
        deployments: res.deployments,
        liveUrl: res.liveUrl,
      });
    } catch (err) {
      const typed = err as Error & { payload?: { build?: BuildRecord } };
      if (typed.payload?.build) {
        setLastBuild(typed.payload.build);
      }
      setError(typed.message || 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRedeploy = async (version: number) => {
    setError(null);
    setRedeployingVer(version);
    try {
      const res = await apiRequest<{
        summary: ProjectSummary;
        deployments: DeploymentRecord[];
      }>(`/api/projects/${encodeURIComponent(projectId)}/redeploy/${version}`, {
        method: 'POST',
      });
      if (res.summary.livePath) {
        setPublishedUrl(`${window.location.origin}${res.summary.livePath}`);
      }
      onRedeployed(res.summary, res.deployments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Redeploy failed');
    } finally {
      setRedeployingVer(null);
    }
  };

  const copyUrl = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#1E2A4A]">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {dict.publishTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#192442]"
            aria-label={dict.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto madar-scroll px-6 py-5 space-y-6">
          {/* Subdomain Configuration */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {dict.subdomainLabel}
            </label>
            <div className="flex items-stretch rounded-lg overflow-hidden border border-slate-300 dark:border-[#243256] bg-slate-50 dark:bg-[#090F20]" dir="ltr">
              <span className="px-3 flex items-center text-xs text-slate-500 bg-slate-100 dark:bg-[#111A33] border-r border-slate-300 dark:border-[#243256]">
                https://
              </span>
              <input
                type="text"
                value={slug}
                onChange={(e) =>
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                }
                className="flex-1 min-w-0 px-3 h-10 bg-transparent font-mono text-sm text-slate-900 dark:text-white outline-none"
                placeholder="my-app"
              />
              <span className="px-3 flex items-center text-xs font-mono text-slate-500 bg-slate-100 dark:bg-[#111A33] border-l border-slate-300 dark:border-[#243256]">
                .{baseDomain}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs min-h-[20px]">
              {checking ? (
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {dict.checkAvailability}
                </span>
              ) : availability?.available ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {dict.slugAvailable}
                </span>
              ) : availability ? (
                <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {dict.slugUnavailable} ({availability.reason})
                </span>
              ) : null}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFix}
              onChange={(e) => setAutoFix(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-600"
            />
            <span>{dict.autoFixBeforePublish}</span>
          </label>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-xs sm:text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Published Live URL Display */}
          {publishedUrl && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111B33] border border-emerald-500/40 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>{dict.liveWorkingUrl}</span>
              </div>
              <div className="flex items-center gap-2" dir="ltr">
                <code className="flex-1 truncate text-xs sm:text-sm font-mono text-slate-900 dark:text-white bg-white dark:bg-[#090F20] px-3 py-2 rounded-lg border border-slate-200 dark:border-[#243256]">
                  {publishedUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyUrl(publishedUrl)}
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#293A63] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1A2648] whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? dict.copied : lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                </button>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'فتح' : 'Open'}</span>
                </a>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                {dict.dnsNote}
              </p>
            </div>
          )}

          {/* Build Log Output */}
          {lastBuild && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {dict.buildLogs}
                </span>
                <span className="tabular-nums font-mono">
                  {lastBuild.durationMs}ms · {lastBuild.bundleSizeBytes} bytes
                </span>
              </div>
              <div
                dir="ltr"
                className="rounded-lg bg-[#070B18] border border-[#1E2A4A] p-3 font-mono text-[11px] leading-relaxed text-slate-300 max-h-40 overflow-y-auto madar-scroll space-y-0.5"
              >
                {lastBuild.logs.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.startsWith('[error]')
                        ? 'text-rose-400'
                        : line.startsWith('[done]')
                          ? 'text-emerald-400'
                          : line.startsWith('[warning]')
                            ? 'text-amber-300'
                            : 'text-slate-300'
                    }
                  >
                    {line}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Deployment history */}
          {deployments.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {dict.deploymentHistory}
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-[#1E2A4A] border border-slate-200 dark:border-[#1E2A4A] rounded-lg overflow-hidden">
                {deployments.slice(0, 8).map((dep) => (
                  <div
                    key={dep.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs bg-white dark:bg-[#090F20]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                        v{dep.version}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-500 tabular-nums truncate">
                        {new Date(dep.createdAt).toLocaleString(lang === 'ar' ? 'ar' : 'en')}
                      </span>
                      {dep.isActive && (
                        <>
                          <span className="text-slate-500">·</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            {lang === 'ar' ? 'نشط' : 'Active'}
                          </span>
                        </>
                      )}
                    </div>
                    {!dep.isActive && (
                      <button
                        type="button"
                        disabled={redeployingVer !== null}
                        onClick={() => handleRedeploy(dep.version)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-[#293A63] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192442] whitespace-nowrap shrink-0"
                      >
                        {redeployingVer === dep.version ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        <span>{dict.redeploy}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-[#1E2A4A] bg-slate-50 dark:bg-[#0B1122]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-slate-300 dark:border-[#293A63] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#192442]"
          >
            {dict.close}
          </button>
          <button
            type="button"
            onClick={handlePublish}
            disabled={publishing || checking || availability?.available === false}
            className="h-10 inline-flex items-center gap-2 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{publishing ? dict.building : dict.publishNow}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
