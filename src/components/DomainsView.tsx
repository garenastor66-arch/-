import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import type { CustomDomainRecord, Lang, ProjectSummary } from '../types';
import { apiRequest } from '../api';
import { FIREBASE_CONSOLE_URLS, FIREBASE_PROJECT_ID } from '../firebase';
import { t } from '../i18n';

interface DomainsViewProps {
  lang: Lang;
  baseDomain: string;
  projects: ProjectSummary[];
  domains: CustomDomainRecord[];
  onRefresh: () => void;
}

export function DomainsView({
  lang,
  baseDomain,
  projects,
  domains,
  onRefresh,
}: DomainsViewProps) {
  const dict = t(lang);
  const [selectedProjectId, setSelectedProjectId] = useState(projects[0]?.id || '');
  const [hostname, setHostname] = useState('');
  const [adding, setAdding] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [editingSlugId, setEditingSlugId] = useState<string | null>(null);
  const [slugDraft, setSlugDraft] = useState('');
  const [savingSlug, setSavingSlug] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const showMsg = (kind: 'ok' | 'error', text: string) => {
    setFeedback({ kind, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleCopy = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleUpdateSubdomain = async (e: React.FormEvent, projectId: string) => {
    e.preventDefault();
    setSavingSlug(true);
    try {
      await apiRequest(`/api/projects/${encodeURIComponent(projectId)}/subdomain`, {
        method: 'PATCH',
        body: JSON.stringify({ slug: slugDraft.toLowerCase().trim() }),
      });
      setEditingSlugId(null);
      showMsg('ok', lang === 'ar' ? 'تم تحديث النطاق الفرعي بنجاح' : 'Subdomain updated');
      onRefresh();
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'Failed to update subdomain');
    } finally {
      setSavingSlug(false);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = selectedProjectId || projects[0]?.id;
    if (!targetProject || !hostname.trim()) return;
    setAdding(true);
    try {
      await apiRequest('/api/domains', {
        method: 'POST',
        body: JSON.stringify({ projectId: targetProject, hostname: hostname.trim() }),
      });
      setHostname('');
      showMsg(
        'ok',
        lang === 'ar'
          ? 'تمت إضافة النطاق. أضف سجلات DNS أدناه ثم اضغط تحقق.'
          : 'Domain added. Configure the DNS records below, then click Verify DNS.'
      );
      onRefresh();
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'Failed to add domain');
    } finally {
      setAdding(false);
    }
  };

  const handleVerifyDomain = async (domainId: string) => {
    setVerifyingId(domainId);
    try {
      const res = await apiRequest<{ domain: CustomDomainRecord }>(
        `/api/domains/${encodeURIComponent(domainId)}/verify`,
        { method: 'POST' }
      );
      showMsg(
        res.domain.status === 'verified' ? 'ok' : 'error',
        res.domain.status === 'verified'
          ? dict.dnsVerified
          : res.domain.lastError || dict.dnsPending
      );
      onRefresh();
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'DNS lookup failed');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDeleteDomain = async (domainId: string) => {
    try {
      await apiRequest(`/api/domains/${encodeURIComponent(domainId)}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      showMsg('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 space-y-10">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{dict.domainsTitle}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{dict.domainsSubtitle}</p>
      </div>

      {/* Linked Firebase Console Quick Links */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-blue-600 dark:text-sky-400">
            {lang === 'ar' ? 'مشروع Firebase المرتبط' : 'Linked Firebase Project'}
          </p>
          <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white" dir="ltr">
            {FIREBASE_PROJECT_ID}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <a
            href={FIREBASE_CONSOLE_URLS.overview}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-slate-300 dark:border-[#243256] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
          >
            <span>{lang === 'ar' ? 'لوحة المشروع' : 'Overview'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href={FIREBASE_CONSOLE_URLS.authSettings}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-slate-300 dark:border-[#243256] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
          >
            <span>{lang === 'ar' ? 'النطاقات المصرحة (Auth)' : 'Authorized Domains'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href={FIREBASE_CONSOLE_URLS.hosting}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium whitespace-nowrap"
          >
            <span>{lang === 'ar' ? 'الاستضافة والنطاقات' : 'Hosting & Domains'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs sm:text-sm ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Section 1: Project Subdomains */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          {dict.subdomainsSection}
        </h2>
        <div className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] divide-y divide-slate-200 dark:divide-[#1E2A4A]">
          {projects.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              {dict.noProjectsYet}
            </p>
          ) : (
            projects.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5"
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold text-sm text-slate-900 dark:text-white">{p.name}</p>
                  {editingSlugId === p.id ? (
                    <form
                      onSubmit={(e) => handleUpdateSubdomain(e, p.id)}
                      className="flex flex-wrap items-center gap-2 pt-1"
                      dir="ltr"
                    >
                      <div className="flex items-center rounded border border-blue-500 overflow-hidden bg-slate-50 dark:bg-[#090F20]">
                        <input
                          type="text"
                          value={slugDraft}
                          onChange={(e) =>
                            setSlugDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                          }
                          className="h-8 px-2.5 text-xs font-mono bg-transparent text-slate-900 dark:text-white outline-none w-40"
                          autoFocus
                        />
                        <span className="px-2 text-xs font-mono text-slate-500">
                          .{baseDomain}
                        </span>
                      </div>
                      <button
                        type="submit"
                        disabled={savingSlug}
                        className="h-8 px-3 rounded bg-blue-600 text-white text-xs font-medium"
                      >
                        {savingSlug ? '...' : dict.save}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSlugId(null)}
                        className="h-8 px-2.5 rounded border border-slate-300 dark:border-[#243256] text-xs"
                      >
                        {dict.cancel}
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono" dir="ltr">
                      <span className="text-slate-700 dark:text-slate-300">{p.subdomainHost}</span>
                      {p.livePath && (
                        <>
                          <span className="text-slate-400">·</span>
                          <a
                            href={p.livePath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-sky-400 hover:underline"
                          >
                            <span>{p.livePath}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {editingSlugId !== p.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSlugId(p.id);
                      setSlugDraft(p.slug);
                    }}
                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B]"
                  >
                    {lang === 'ar' ? 'تغيير النطاق' : 'Change Subdomain'}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Section 2: Connect External Custom Domain */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          {dict.customDomainsSection}
        </h2>

        <form
          onSubmit={handleAddDomain}
          className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] p-5 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {dict.selectProject}
            </label>
            <select
              value={selectedProjectId || projects[0]?.id || ''}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.slug})
                </option>
              ))}
            </select>
          </div>
          <div className="flex-[1.5] min-w-[220px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              {lang === 'ar' ? 'اسم الدومين الخارجي' : 'Custom Hostname'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              placeholder={dict.hostnamePlaceholder}
              required
              className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={adding || projects.length === 0}
            className="h-10 inline-flex items-center gap-2 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            <span>{dict.addCustomDomain}</span>
          </button>
        </form>

        {/* Connected Domains List */}
        {domains.length > 0 && (
          <div className="space-y-4">
            {domains.map((dom) => (
              <div
                key={dom.id}
                className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Globe className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                      <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white" dir="ltr">
                        {dom.hostname}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-xs text-slate-500">{dom.projectName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          dom.status === 'verified'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {dom.status === 'verified' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5" />
                        )}
                        {dom.status === 'verified' ? dict.dnsVerified : dict.dnsPending}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <Shield className="w-3.5 h-3.5" />
                        {dom.sslStatus === 'proxy_managed'
                          ? dict.sslProxyManaged
                          : dict.sslAwaitingDns}
                      </span>
                      {dom.lastCheckedAt && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 tabular-nums">
                            {dict.lastChecked}:{' '}
                            {new Date(dom.lastCheckedAt).toLocaleTimeString(lang === 'ar' ? 'ar' : 'en')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleVerifyDomain(dom.id)}
                      disabled={verifyingId === dom.id}
                      className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-blue-500/40 text-xs font-medium text-blue-700 dark:text-sky-300 hover:bg-blue-500/10 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${verifyingId === dom.id ? 'animate-spin' : ''}`} />
                      <span>{verifyingId === dom.id ? dict.verifying : dict.verifyDns}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDomain(dom.id)}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10"
                      title={dict.delete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Real DNS Setup Records */}
                <div className="rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-200 dark:border-[#1E2A4A] p-4 space-y-2.5 text-xs">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    {dict.dnsInstructionsTitle}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3" dir="ltr">
                    <div className="p-3 rounded border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-500">TXT Record (Verification)</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(`${dom.id}-txt`, dom.verificationToken)}
                          className="text-blue-500 inline-flex items-center gap-1"
                        >
                          {copiedKey === `${dom.id}-txt` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedKey === `${dom.id}-txt` ? dict.copied : 'Copy'}
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                        Host: _madar-verify.{dom.hostname}
                      </div>
                      <div className="font-mono text-[11px] text-blue-600 dark:text-sky-400 break-all">
                        Value: {dom.verificationToken}
                      </div>
                    </div>

                    <div className="p-3 rounded border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-500">CNAME Record (Routing)</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(`${dom.id}-cname`, dom.expectedSubdomain || baseDomain)
                          }
                          className="text-blue-500 inline-flex items-center gap-1"
                        >
                          {copiedKey === `${dom.id}-cname` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedKey === `${dom.id}-cname` ? dict.copied : 'Copy'}
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                        Host: {dom.hostname}
                      </div>
                      <div className="font-mono text-[11px] text-blue-600 dark:text-sky-400 break-all">
                        Value: {dom.expectedSubdomain || baseDomain}
                      </div>
                    </div>
                  </div>

                  {dom.lastError && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 pt-1">
                      {dom.lastError}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Transparent Hosting / SSL Note */}
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 pt-2">
          {dict.dnsNote}
        </p>
      </section>
    </div>
  );
}
