import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardOverview, Lang, ProjectStatus, ProjectSummary } from '../types';
import { downloadProjectZip } from '../api';
import { t } from '../i18n';

interface DashboardViewProps {
  lang: Lang;
  overview: DashboardOverview | null;
  loading: boolean;
  onOpenProject: (projectId: string) => void;
  onCloneProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onNewProject: () => void;
  onOpenGithubImport: () => void;
}

export function DashboardView({
  lang,
  overview,
  loading,
  onOpenProject,
  onCloneProject,
  onDeleteProject,
  onRenameProject,
  onNewProject,
  onOpenGithubImport,
}: DashboardViewProps) {
  const dict = t(lang);
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'projects' | 'logs'>('projects');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [expandedBuildId, setExpandedBuildId] = useState<string | null>(null);

  const filteredProjects = useMemo(() => {
    const list = overview?.projects || [];
    return list.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.slug.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [overview?.projects, statusFilter, search]);

  const startRename = (p: ProjectSummary) => {
    setRenamingId(p.id);
    setRenameValue(p.name);
  };

  const commitRename = (e: React.FormEvent, projectId: string) => {
    e.preventDefault();
    if (renameValue.trim()) {
      onRenameProject(projectId, renameValue.trim());
    }
    setRenamingId(null);
  };

  const statusTextColor = (status: ProjectStatus) => {
    if (status === 'published') return 'text-emerald-700 dark:text-emerald-400';
    if (status === 'error') return 'text-rose-700 dark:text-rose-400';
    if (status === 'building') return 'text-amber-700 dark:text-amber-400';
    return 'text-slate-600 dark:text-slate-400';
  };

  if (loading && !overview) {
    return (
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-16 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
      </div>
    );
  }

  const stats = overview?.stats || {
    totalProjects: 0,
    publishedCount: 0,
    errorCount: 0,
    buildingCount: 0,
    totalVisits: 0,
    totalBuilds: 0,
    customDomainsCount: 0,
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 space-y-8">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {dict.dashboardTitle}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? 'إحصائيات حقيقية من عمليات البناء والنشر والزيارات المباشرة.'
              : 'Live figures aggregated from actual builds, deployments, and hosted site visits.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenGithubImport}
            className="h-10 inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 dark:border-[#243256] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
          >
            <Github className="w-4 h-4" />
            <span>{dict.importGithub}</span>
          </button>
          <button
            type="button"
            onClick={onNewProject}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{dict.startBuilding}</span>
          </button>
        </div>
      </div>

      {/* Metrics Strip (single flat hairline row) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-[#1E2A4A] rounded-xl overflow-hidden bg-white dark:bg-[#0D1426] divide-x divide-y lg:divide-y-0 divide-slate-200 dark:divide-[#1E2A4A] rtl:divide-x-reverse">
        {[
          { label: dict.totalProjects, value: stats.totalProjects },
          { label: dict.publishedSites, value: stats.publishedCount },
          { label: dict.totalVisits, value: stats.totalVisits },
          { label: dict.totalBuilds, value: stats.totalBuilds },
        ].map((metric, idx) => (
          <div key={idx} className="p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">{metric.label}</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {metric.value}
            </p>
          </div>
        ))}
      </div>

      {/* Real Visits Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
          {dict.visitsLast7Days}
        </h2>
        <div className="h-[220px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={overview?.visitSeries || []}>
              <defs>
                <linearGradient id="madarVisitsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="label" stroke="#94A3B8" fontSize={12} />
              <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: '#0D1426',
                  border: '1px solid #1E2A4A',
                  borderRadius: 8,
                  color: '#EEF2FF',
                  fontSize: 12,
                }}
              />
              <Area
                type="monotone"
                dataKey="visits"
                stroke="#3B82F6"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#madarVisitsFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-[#1E2A4A] pb-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#121B33]">
          <button
            type="button"
            onClick={() => setTab('projects')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'projects'
                ? 'bg-white dark:bg-[#1F2C52] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {dict.projectsList}
          </button>
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'logs'
                ? 'bg-white dark:bg-[#1F2C52] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {dict.buildLogs}
          </button>
        </div>

        {tab === 'projects' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={dict.searchProjects}
                className="h-9 ps-9 pe-3 rounded-lg bg-white dark:bg-[#0D1426] border border-slate-300 dark:border-[#243256] text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500 w-56"
              />
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#121B33] text-xs">
              {(['all', 'published', 'draft', 'error'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white dark:bg-[#1F2C52] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st === 'all' ? dict.filterAll : dict.statusLabels[st]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Projects Table */}
      {tab === 'projects' && (
        <>
          {filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#243256] p-12 text-center space-y-3">
              <FolderOpen className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {dict.noProjectsYet}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {dict.noProjectsDesc}
              </p>
              <button
                type="button"
                onClick={onNewProject}
                className="mt-2 h-10 inline-flex items-center gap-2 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>{dict.createFirstProject}</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 dark:border-[#1E2A4A] text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 text-start font-medium">{lang === 'ar' ? 'المشروع' : 'Project'}</th>
                    <th className="py-3 px-4 text-start font-medium">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="py-3 px-4 text-start font-medium">{lang === 'ar' ? 'الرابط المباشر' : 'Live URL'}</th>
                    <th className="py-3 px-4 text-end font-medium">{lang === 'ar' ? 'الزيارات' : 'Visits'}</th>
                    <th className="py-3 px-4 text-start font-medium">{lang === 'ar' ? 'آخر نشر' : 'Last Deploy'}</th>
                    <th className="py-3 px-4 text-end font-medium">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#1E2A4A]">
                  {filteredProjects.map((proj) => (
                    <tr
                      key={proj.id}
                      className="hover:bg-slate-50 dark:hover:bg-[#111A31] transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        {renamingId === proj.id ? (
                          <form onSubmit={(e) => commitRename(e, proj.id)} className="flex items-center gap-2">
                            <input
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              className="h-8 px-2 rounded border border-blue-500 bg-transparent text-xs outline-none"
                              autoFocus
                            />
                            <button type="submit" className="text-xs text-blue-500 font-medium">
                              {dict.save}
                            </button>
                          </form>
                        ) : (
                          <div>
                            <button
                              type="button"
                              onClick={() => onOpenProject(proj.id)}
                              className="font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-sky-400 text-start"
                            >
                              {proj.name}
                            </button>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {dict.stackLabels[proj.stack]}
                              <span className="mx-1.5">·</span>
                              <span className="font-mono tabular-nums">v{proj.activeVersion}</span>
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusTextColor(proj.status)}`}>
                          {proj.status === 'published' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : proj.status === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5" />
                          ) : null}
                          {dict.statusLabels[proj.status]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs" dir="ltr">
                        {proj.livePath ? (
                          <a
                            href={proj.livePath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-sky-400 hover:underline"
                          >
                            <span>{proj.livePath}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400 font-mono">{proj.subdomainHost}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                        {proj.visitCount}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {proj.lastPublishedAt
                          ? new Date(proj.lastPublishedAt).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')
                          : '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors whitespace-nowrap"
                          >
                            {dict.openStudio}
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(proj)}
                            title={dict.rename}
                            className="p-1.5 rounded text-slate-500 hover:text-blue-500"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onCloneProject(proj.id)}
                            title={dict.clone}
                            className="p-1.5 rounded text-slate-500 hover:text-blue-500"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProjectZip(proj.id, proj.slug)}
                            title={dict.exportZip}
                            className="p-1.5 rounded text-slate-500 hover:text-blue-500"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProject(proj.id)}
                            title={dict.delete}
                            className="p-1.5 rounded text-slate-500 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Build Logs Tab */}
      {tab === 'logs' && (
        <div className="space-y-3">
          {(overview?.recentBuilds || []).length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">
              {lang === 'ar' ? 'لا توجد عمليات بناء مسجلة بعد.' : 'No build records yet.'}
            </p>
          ) : (
            (overview?.recentBuilds || []).map((b) => (
              <div
                key={b.id}
                className="rounded-xl border border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0D1426] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedBuildId(expandedBuildId === b.id ? null : b.id)}
                  className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-slate-50 dark:hover:bg-[#111A31]"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`font-semibold ${
                        b.status === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {b.status === 'success' ? (lang === 'ar' ? 'نجح' : 'Success') : (lang === 'ar' ? 'فشل' : 'Failed')}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-medium text-slate-900 dark:text-white">{b.projectName}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500 tabular-nums">v{b.version}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500">{b.commitSummary}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-slate-500 tabular-nums">
                    <span>{b.durationMs}ms</span>
                    <span>{Math.ceil(b.bundleSizeBytes / 1024)} KB</span>
                    <span>{new Date(b.createdAt).toLocaleString(lang === 'ar' ? 'ar' : 'en')}</span>
                  </div>
                </button>
                {expandedBuildId === b.id && (
                  <div
                    dir="ltr"
                    className="border-t border-slate-200 dark:border-[#1E2A4A] bg-[#070B18] p-4 font-mono text-[11px] leading-relaxed text-slate-300 space-y-0.5 max-h-56 overflow-y-auto madar-scroll"
                  >
                    {b.logs.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
