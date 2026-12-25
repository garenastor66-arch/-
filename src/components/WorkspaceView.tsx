import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  BuildDiagnostic,
  BuildRecord,
  DeploymentRecord,
  Lang,
  ProjectDetail,
  ProjectSummary,
  RevisionMeta,
} from '../types';
import { apiRequest, downloadProjectZip, streamSsePost } from '../api';
import { t } from '../i18n';
import { CodeEditor } from './CodeEditor';
import { PublishModal } from './PublishModal';

interface WorkspaceViewProps {
  lang: Lang;
  baseDomain: string;
  project: ProjectDetail;
  initialRevisions: RevisionMeta[];
  initialDeployments: DeploymentRecord[];
  initialPreviewHtml: string;
  initialPages: string[];
  initialDiagnostics: BuildDiagnostic[];
  onSummaryUpdated: (summary: ProjectSummary) => void;
}

type SideTab = 'chat' | 'files' | 'assets' | 'history';
type MobilePane = 'side' | 'code' | 'preview';
type ViewportSize = 'desktop' | 'tablet' | 'mobile';

interface ConsoleEntry {
  id: number;
  level: 'log' | 'warn' | 'error' | 'runtime-error';
  text: string;
  time: string;
}

export function WorkspaceView({
  lang,
  baseDomain,
  project,
  initialRevisions,
  initialDeployments,
  initialPreviewHtml,
  initialPages,
  initialDiagnostics,
  onSummaryUpdated,
}: WorkspaceViewProps) {
  const dict = t(lang);
  const [files, setFiles] = useState<Record<string, string>>(project.files);
  const [dirty, setDirty] = useState(false);
  const [activeFile, setActiveFile] = useState<string>(() => {
    const keys = Object.keys(project.files);
    return (
      keys.find((k) => k === 'index.html' || k === 'src/App.tsx') || keys[0] || 'index.html'
    );
  });
  const [assets, setAssets] = useState(project.assets);
  const [chatHistory, setChatHistory] = useState(project.chatHistory);
  const [revisions, setRevisions] = useState(initialRevisions);
  const [deployments, setDeployments] = useState(initialDeployments);
  const [summary, setSummary] = useState(project.summary);
  const [previewHtml, setPreviewHtml] = useState(initialPreviewHtml);
  const [pages, setPages] = useState(initialPages);
  const [activePage, setActivePage] = useState(initialPages[0] || 'index.html');
  const [diagnostics, setDiagnostics] = useState<BuildDiagnostic[]>(initialDiagnostics);

  const [sideTab, setSideTab] = useState<SideTab>('chat');
  const [mobilePane, setMobilePane] = useState<MobilePane>('preview');
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [showPublish, setShowPublish] = useState(false);
  const [autoPreview, setAutoPreview] = useState(true);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);
  const [lastBuildMs, setLastBuildMs] = useState<number | null>(null);

  // Runtime console state captured from sandboxed preview iframe
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [showConsole, setShowConsole] = useState(false);
  const consoleIdRef = useRef(1);

  // Quick file palette (Cmd/Ctrl + P)
  const [showQuickOpen, setShowQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  const [saving, setSaving] = useState(false);
  const [building, setBuilding] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatProgress, setChatProgress] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [addingFile, setAddingFile] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [iframeKey, setIframeKey] = useState(1);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const liveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setFiles(project.files);
    const keys = Object.keys(project.files);
    setActiveFile(
      keys.find((k) => k === 'index.html' || k === 'src/App.tsx') || keys[0] || 'index.html'
    );
    setAssets(project.assets);
    setChatHistory(project.chatHistory);
    setRevisions(initialRevisions);
    setDeployments(initialDeployments);
    setSummary(project.summary);
    setPreviewHtml(initialPreviewHtml);
    setPages(initialPages);
    setActivePage(initialPages[0] || 'index.html');
    setDiagnostics(initialDiagnostics);
    setConsoleLogs([]);
    setDirty(false);
    setIframeKey((k) => k + 1);
  }, [project.id]);

  // Listen to safe postMessage logs from sandboxed preview iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || payload.source !== 'madar-preview') return;
      const lvl = payload.level as ConsoleEntry['level'];
      const entry: ConsoleEntry = {
        id: consoleIdRef.current++,
        level: ['log', 'warn', 'error', 'runtime-error'].includes(lvl) ? lvl : 'log',
        text: String(payload.text || '').slice(0, 1000),
        time: new Date().toLocaleTimeString(lang === 'ar' ? 'ar' : 'en', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
      setConsoleLogs((prev) => [...prev.slice(-79), entry]);
      if (lvl === 'runtime-error') {
        setShowConsole(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [lang]);

  // Global Cmd/Ctrl + P quick file switcher
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setQuickQuery('');
        setShowQuickOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setShowQuickOpen(false);
        setFullscreenPreview(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Debounced ephemeral live preview when typing
  useEffect(() => {
    if (!autoPreview || !dirty) return;
    if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
    liveDebounceRef.current = setTimeout(async () => {
      try {
        const res = await apiRequest<{
          previewHtml: string;
          pages: string[];
          diagnostics: BuildDiagnostic[];
          durationMs: number;
        }>(`/api/projects/${encodeURIComponent(project.id)}/preview-live`, {
          method: 'POST',
          body: JSON.stringify({ files, activePage }),
        });
        setPreviewHtml(res.previewHtml);
        setPages(res.pages);
        setDiagnostics(res.diagnostics);
        setLastBuildMs(res.durationMs);
        setConsoleLogs([]);
        setIframeKey((k) => k + 1);
      } catch {
        // Keep last preview on transient error
      }
    }, 750);
    return () => {
      if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
    };
  }, [files, autoPreview, dirty, project.id, activePage]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory.length, chatProgress]);

  const showToast = (kind: 'ok' | 'error', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 3200);
  };

  const sortedFileKeys = useMemo(
    () => Object.keys(files).sort((a, b) => a.localeCompare(b)),
    [files]
  );

  const quickFilteredFiles = useMemo(() => {
    if (!quickQuery.trim()) return sortedFileKeys;
    const q = quickQuery.toLowerCase();
    return sortedFileKeys.filter((k) => k.toLowerCase().includes(q));
  }, [sortedFileKeys, quickQuery]);

  const activeErrorLines = useMemo(
    () =>
      diagnostics
        .filter((d) => d.file === activeFile && d.severity === 'error')
        .map((d) => d.line),
    [diagnostics, activeFile]
  );

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const runtimeErrors = consoleLogs.filter((c) => c.level === 'runtime-error' || c.level === 'error');

  const handleSaveFiles = async (overrideFiles?: Record<string, string>) => {
    const targetFiles = overrideFiles || files;
    setSaving(true);
    try {
      const res = await apiRequest<{
        files: Record<string, string>;
        revision: RevisionMeta;
        previewHtml: string;
        pages: string[];
        diagnostics: BuildDiagnostic[];
        status: ProjectSummary['status'];
      }>(`/api/projects/${encodeURIComponent(project.id)}/files`, {
        method: 'PUT',
        body: JSON.stringify({ files: targetFiles, activePage }),
      });
      setFiles(res.files);
      setDirty(false);
      setRevisions((prev) => [res.revision, ...prev]);
      setPreviewHtml(res.previewHtml);
      setPages(res.pages);
      setDiagnostics(res.diagnostics);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
      const nextSummary = { ...summary, status: res.status, activeVersion: res.revision.version };
      setSummary(nextSummary);
      onSummaryUpdated(nextSummary);
      showToast('ok', dict.saved);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleManualBuild = async () => {
    if (dirty) {
      await handleSaveFiles();
    }
    setBuilding(true);
    try {
      const res = await apiRequest<{
        build: BuildRecord;
        previewHtml: string;
        pages: string[];
        diagnostics: BuildDiagnostic[];
        status: ProjectSummary['status'];
      }>(`/api/projects/${encodeURIComponent(project.id)}/build`, { method: 'POST' });
      setPreviewHtml(res.previewHtml);
      setPages(res.pages);
      setDiagnostics(res.diagnostics);
      setLastBuildMs(res.build.durationMs);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
      const nextSummary = { ...summary, status: res.status };
      setSummary(nextSummary);
      onSummaryUpdated(nextSummary);
      showToast(
        res.build.status === 'success' ? 'ok' : 'error',
        res.build.status === 'success'
          ? `${lang === 'ar' ? 'اكتمل البناء في' : 'Built in'} ${res.build.durationMs}ms`
          : `${res.diagnostics.length} ${lang === 'ar' ? 'أخطاء في البناء' : 'build issue(s)'}`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Build failed');
    } finally {
      setBuilding(false);
    }
  };

  const handleAutoFix = async () => {
    setFixing(true);
    try {
      const res = await apiRequest<{
        files: Record<string, string>;
        chatHistory?: typeof chatHistory;
        previewHtml: string;
        pages?: string[];
        diagnostics: BuildDiagnostic[];
        status?: ProjectSummary['status'];
        summary?: string;
        message?: string;
      }>(`/api/projects/${encodeURIComponent(project.id)}/autofix`, {
        method: 'POST',
        body: JSON.stringify({ lang }),
      });
      setFiles(res.files);
      setDirty(false);
      if (res.chatHistory) setChatHistory(res.chatHistory);
      if (res.pages) setPages(res.pages);
      setPreviewHtml(res.previewHtml);
      setDiagnostics(res.diagnostics);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
      if (res.status) {
        const nextSummary = { ...summary, status: res.status };
        setSummary(nextSummary);
        onSummaryUpdated(nextSummary);
      }
      showToast('ok', res.summary || res.message || dict.saved);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Auto-fix failed');
    } finally {
      setFixing(false);
    }
  };

  const handleFixRuntimeError = async (errText: string) => {
    setSideTab('chat');
    setMobilePane('side');
    const prompt =
      lang === 'ar'
        ? `حدث خطأ وقت التشغيل في المعاينة المباشرة، يرجى إصلاحه بالكامل:\n${errText}`
        : `Fix this runtime error observed in live preview:\n${errText}`;
    await submitChatInstruction(prompt);
  };

  const submitChatInstruction = async (message: string) => {
    if (!message.trim() || chatBusy) return;
    setChatBusy(true);
    setChatProgress(lang === 'ar' ? 'جاري تحليل التعديل المطلوب...' : 'Analyzing request...');
    try {
      if (dirty) {
        await handleSaveFiles();
      }
      const res = await streamSsePost<{
        files: Record<string, string>;
        chatHistory: typeof chatHistory;
        revision: RevisionMeta;
        build: BuildRecord;
        previewHtml: string;
        pages: string[];
        diagnostics: BuildDiagnostic[];
        status: ProjectSummary['status'];
      }>(
        `/api/projects/${encodeURIComponent(project.id)}/chat-stream`,
        { message, lang },
        (ev) => {
          if (ev.message) setChatProgress(ev.message);
        }
      );
      setFiles(res.files);
      setChatHistory(res.chatHistory);
      setRevisions((prev) => [res.revision, ...prev]);
      setPreviewHtml(res.previewHtml);
      setPages(res.pages);
      setDiagnostics(res.diagnostics);
      setLastBuildMs(res.build?.durationMs ?? null);
      setConsoleLogs([]);
      setDirty(false);
      setIframeKey((k) => k + 1);
      if (!res.files[activeFile]) {
        const nextKeys = Object.keys(res.files);
        if (nextKeys[0]) setActiveFile(nextKeys[0]);
      }
      const nextSummary = { ...summary, status: res.status, activeVersion: res.revision.version };
      setSummary(nextSummary);
      onSummaryUpdated(nextSummary);
    } catch (err) {
      setChatInput(message);
      showToast('error', err instanceof Error ? err.message : 'AI edit failed');
    } finally {
      setChatBusy(false);
      setChatProgress(null);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || chatBusy) return;
    setChatInput('');
    await submitChatInstruction(message);
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFileName.trim().replace(/^\/+/, '');
    if (!clean || files[clean] !== undefined) return;
    const starter = clean.endsWith('.html')
      ? `<!doctype html>\n<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">\n<head>\n  <meta charset="UTF-8" />\n  <title>${clean}</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <h1>${clean}</h1>\n</body>\n</html>\n`
      : clean.endsWith('.css')
        ? `/* ${clean} */\n`
        : '';
    const next = { ...files, [clean]: starter };
    setFiles(next);
    setActiveFile(clean);
    setNewFileName('');
    setAddingFile(false);
    await handleSaveFiles(next);
  };

  const handleDeleteFile = async (target: string) => {
    if (Object.keys(files).length <= 1) return;
    const next = { ...files };
    delete next[target];
    setFiles(next);
    if (activeFile === target) {
      setActiveFile(Object.keys(next)[0]);
    }
    await handleSaveFiles(next);
  };

  const handleRestoreRevision = async (revId: string) => {
    setRestoringId(revId);
    try {
      const res = await apiRequest<{
        files: Record<string, string>;
        previewHtml: string;
        pages: string[];
        diagnostics: BuildDiagnostic[];
        status: ProjectSummary['status'];
      }>(`/api/projects/${encodeURIComponent(project.id)}/revisions/${encodeURIComponent(revId)}/restore`, {
        method: 'POST',
      });
      setFiles(res.files);
      setDirty(false);
      setPreviewHtml(res.previewHtml);
      setPages(res.pages);
      setDiagnostics(res.diagnostics);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
      if (!res.files[activeFile]) setActiveFile(Object.keys(res.files)[0] || '');
      const nextSummary = { ...summary, status: res.status };
      setSummary(nextSummary);
      onSummaryUpdated(nextSummary);
      showToast('ok', lang === 'ar' ? 'تمت استعادة الإصدار بنجاح' : 'Revision restored');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setRestoringId(null);
    }
  };

  const handleAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] || '';
      const res = await apiRequest<{ assets: typeof assets }>(
        `/api/projects/${encodeURIComponent(project.id)}/assets`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'image/png',
            dataBase64: base64,
          }),
        }
      );
      setAssets(res.assets);
      showToast('ok', lang === 'ar' ? 'تم رفع الملف بنجاح' : 'Asset uploaded');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    try {
      const res = await apiRequest<{ assets: typeof assets }>(
        `/api/projects/${encodeURIComponent(project.id)}/assets/${encodeURIComponent(assetId)}`,
        { method: 'DELETE' }
      );
      setAssets(res.assets);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleSwitchPage = async (page: string) => {
    setActivePage(page);
    try {
      const res = await apiRequest<{ previewHtml: string }>(
        `/api/projects/${encodeURIComponent(project.id)}/preview`,
        { method: 'POST', body: JSON.stringify({ page }) }
      );
      setPreviewHtml(res.previewHtml);
      setConsoleLogs([]);
      setIframeKey((k) => k + 1);
    } catch {
      // Keep current preview
    }
  };

  const handleCopyPath = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleDownloadZip = async () => {
    try {
      await downloadProjectZip(project.id, summary.slug);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'ZIP download failed');
    }
  };

  const previewWidthClass =
    viewport === 'mobile' ? 'max-w-[390px]' : viewport === 'tablet' ? 'max-w-[768px]' : 'max-w-full';

  return (
    <div className="flex flex-col h-[calc(100vh-57px)] w-full overflow-hidden bg-[#F6F8FC] dark:bg-[#070B18]">
      {/* Workspace Action Toolbar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0B1122] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-[160px] sm:max-w-[240px]">
            {summary.name}
          </h1>
          <span className="hidden md:inline text-xs text-slate-400">·</span>
          <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {dict.stackLabels[summary.stack]}
          </span>
          <span className="text-xs text-slate-400">·</span>
          <span
            className={`text-xs font-medium whitespace-nowrap ${
              summary.status === 'published'
                ? 'text-emerald-600 dark:text-emerald-400'
                : summary.status === 'error'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {dirty ? dict.unsaved : dict.statusLabels[summary.status]}
          </span>
          {lastBuildMs !== null && (
            <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
              · {lastBuildMs}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setQuickQuery('');
              setShowQuickOpen(true);
            }}
            className="h-8 hidden md:inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-[#243256] text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
            title="Ctrl/Cmd + P"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px]">Ctrl+P</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoPreview((a) => !a)}
            className={`h-8 hidden sm:inline-flex items-center gap-1 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              autoPreview
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-[#243256] text-slate-500'
            }`}
            title={lang === 'ar' ? 'تحديث المعاينة تلقائياً أثناء الكتابة' : 'Auto-rebuild preview while typing'}
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{lang === 'ar' ? 'معاينة تلقائية' : 'Live Sync'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveFiles()}
            disabled={saving || !dirty}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] disabled:opacity-45 whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{saving ? dict.saving : dict.save}</span>
          </button>

          <button
            type="button"
            onClick={handleManualBuild}
            disabled={building}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
          >
            {building ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{dict.buildCheck}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] whitespace-nowrap"
            title={dict.exportZip}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {summary.livePath && (
            <a
              href={summary.livePath}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 hidden sm:inline-flex items-center gap-1.5 px-3 rounded-lg border border-emerald-500/40 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'الموقع' : 'Live'}</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowPublish(true)}
            className="h-8 inline-flex items-center gap-1.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{dict.publishProject}</span>
          </button>
        </div>
      </div>

      {/* Mobile pane selector */}
      <div className="flex lg:hidden items-center gap-1 p-1.5 border-b border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0B1122] shrink-0">
        {([
          { id: 'side', label: dict.chatTab },
          { id: 'code', label: dict.code },
          { id: 'preview', label: dict.preview },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePane(tab.id)}
            className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${
              mobilePane === tab.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Toast message */}
      {toast && (
        <div
          className={`fixed bottom-4 inset-x-0 mx-auto w-fit z-40 px-4 py-2 rounded-lg text-xs font-medium shadow-lg border ${
            toast.kind === 'ok'
              ? 'bg-emerald-950 text-emerald-200 border-emerald-700'
              : 'bg-rose-950 text-rose-200 border-rose-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main 3-column IDE layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Sidebar: Chat / Files / Assets / History */}
        {!fullscreenPreview && (
          <aside
            className={`${
              mobilePane === 'side' ? 'flex' : 'hidden'
            } lg:flex flex-col w-full lg:w-[320px] xl:w-[340px] shrink-0 border-e border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0B1122] min-h-0`}
          >
            {/* Sidebar tab strip */}
            <div className="grid grid-cols-4 border-b border-slate-200 dark:border-[#1E2A4A] bg-slate-50 dark:bg-[#090F20]">
              {([
                { id: 'chat', icon: MessageSquare, label: lang === 'ar' ? 'مدار' : 'Chat' },
                { id: 'files', icon: FolderOpen, label: dict.filesTab },
                { id: 'assets', icon: ImageIcon, label: dict.assetsTab },
                { id: 'history', icon: History, label: dict.historyTab },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSideTab(tab.id)}
                    className={`flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors ${
                      sideTab === tab.id
                        ? 'border-blue-600 text-blue-600 dark:text-sky-400 bg-white dark:bg-[#0D1426]'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="truncate max-w-full px-1">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {sideTab === 'chat' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto madar-scroll p-3.5 space-y-3">
                  {chatHistory.length === 0 && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {lang === 'ar'
                        ? 'اكتب أي تعديل تريده على المشروع وسيتم تطبيقه مباشرة ببث حي على الملفات مع تحديث المعاينة وإصلاح الأخطاء تلقائياً.'
                        : 'Ask for any change and Madar streams updates directly to your files with automatic build repair.'}
                    </p>
                  )}
                  {chatHistory.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-lg p-3 text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-blue-600/10 dark:bg-blue-500/15 text-slate-900 dark:text-slate-100 border border-blue-500/20'
                          : 'bg-slate-100 dark:bg-[#121B33] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-[#1E2A4A]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      {msg.changedFiles && msg.changedFiles.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-[#243256] flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-[11px]" dir="ltr">
                          {msg.changedFiles.map((cf) => (
                            <button
                              key={cf}
                              type="button"
                              onClick={() => {
                                if (files[cf] !== undefined) {
                                  setActiveFile(cf);
                                  setMobilePane('code');
                                }
                              }}
                              className="text-blue-600 dark:text-sky-400 hover:underline"
                            >
                              {cf}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {chatBusy && (
                    <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-sky-400 px-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>{chatProgress || (lang === 'ar' ? 'جاري التعديل...' : 'Updating...')}</span>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleSendChat} className="p-3 border-t border-slate-200 dark:border-[#1E2A4A] space-y-2">
                  <textarea
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendChat(e);
                      }
                    }}
                    rows={3}
                    disabled={chatBusy}
                    placeholder={dict.chatPlaceholder}
                    className="w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] p-2.5 text-xs text-slate-900 dark:text-slate-100 resize-none outline-none focus:border-blue-500"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {errorCount > 0 ? (
                      <button
                        type="button"
                        onClick={handleAutoFix}
                        disabled={fixing}
                        className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-rose-600/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-medium hover:bg-rose-600/25 whitespace-nowrap"
                      >
                        {fixing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wrench className="w-3 h-3" />}
                        <span>{dict.autoFix}</span>
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="submit"
                      disabled={chatBusy || !chatInput.trim()}
                      className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{dict.send}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {sideTab === 'files' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2.5 border-b border-slate-200 dark:border-[#1E2A4A] flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                    {sortedFileKeys.length} {dict.filesLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAddingFile((s) => !s)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-blue-600 dark:text-sky-400 hover:bg-blue-500/10"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>{dict.newFile}</span>
                  </button>
                </div>
                {addingFile && (
                  <form onSubmit={handleCreateFile} className="p-2.5 border-b border-slate-200 dark:border-[#1E2A4A] flex gap-1.5">
                    <input
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="about.html"
                      dir="ltr"
                      className="flex-1 min-w-0 h-8 rounded bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-2 text-xs font-mono outline-none focus:border-blue-500"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="h-8 px-2.5 rounded bg-blue-600 text-white text-xs font-medium"
                    >
                      +
                    </button>
                  </form>
                )}
                <div className="flex-1 overflow-y-auto madar-scroll py-1.5">
                  {sortedFileKeys.map((fileKey) => (
                    <div
                      key={fileKey}
                      className={`group flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                        activeFile === fileKey
                          ? 'bg-blue-600/12 text-blue-700 dark:text-sky-300 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#131D36]'
                      }`}
                      onClick={() => {
                        setActiveFile(fileKey);
                        setMobilePane('code');
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0" dir="ltr">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="font-mono truncate">{fileKey}</span>
                      </div>
                      {sortedFileKeys.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteFile(fileKey);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-500"
                          title={dict.deleteFile}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sideTab === 'assets' && (
              <div className="flex-1 flex flex-col min-h-0 p-3 space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.css,.json,.txt"
                  onChange={handleAssetUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="h-9 w-full inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-[#2C3E6B] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-sky-400 transition-colors"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{dict.uploadAsset}</span>
                </button>

                <div className="flex-1 overflow-y-auto madar-scroll space-y-2">
                  {assets.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-6">
                      {lang === 'ar' ? 'لا توجد أصول مرفوعة بعد.' : 'No uploaded assets yet.'}
                    </p>
                  ) : (
                    assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-[#1E2A4A] bg-slate-50 dark:bg-[#090F20]"
                      >
                        {asset.mimeType.startsWith('image/') ? (
                          <img
                            src={asset.url}
                            alt={asset.originalName}
                            className="w-10 h-10 rounded object-cover shrink-0 bg-slate-900"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded flex items-center justify-center bg-slate-200 dark:bg-[#131D36] shrink-0">
                            <FileCode2 className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate text-slate-800 dark:text-slate-200">
                            {asset.originalName}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono tabular-nums">
                            {Math.ceil(asset.sizeBytes / 1024)} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyPath(asset.id, `assets/${asset.filename}`)}
                          className="p-1.5 rounded text-slate-500 hover:text-blue-500"
                          title={dict.copyPath}
                        >
                          {copiedId === asset.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(asset.id)}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-500"
                          title={dict.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {sideTab === 'history' && (
              <div className="flex-1 overflow-y-auto madar-scroll divide-y divide-slate-200 dark:divide-[#1E2A4A]">
                {revisions.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center p-6">
                    {lang === 'ar' ? 'لا يوجد سجل تعديلات بعد.' : 'No revisions recorded yet.'}
                  </p>
                ) : (
                  revisions.map((rev) => (
                    <div key={rev.id} className="p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          v{rev.version}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(rev.createdAt).toLocaleTimeString(lang === 'ar' ? 'ar' : 'en', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-snug">{rev.summary}</p>
                      <button
                        type="button"
                        disabled={restoringId !== null}
                        onClick={() => handleRestoreRevision(rev.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline pt-0.5"
                      >
                        {restoringId === rev.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        <span>{dict.restore}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>
        )}

        {/* Center Code Editor + Diagnostics */}
        {!fullscreenPreview && (
          <section
            className={`${
              mobilePane === 'code' ? 'flex' : 'hidden'
            } lg:flex flex-col flex-1 min-w-0 min-h-0 border-e border-slate-200 dark:border-[#1E2A4A]`}
          >
            <div className="flex-1 min-h-0">
              <CodeEditor
                filename={activeFile}
                value={files[activeFile] ?? ''}
                onChange={(nextVal) => {
                  setFiles((prev) => ({ ...prev, [activeFile]: nextVal }));
                  setDirty(true);
                }}
                onSave={() => handleSaveFiles()}
                lang={lang}
                errorLines={activeErrorLines}
              />
            </div>

            {diagnostics.length > 0 && (
              <div className="border-t border-rose-500/30 bg-rose-50 dark:bg-[#190F17] px-3 py-2 max-h-36 overflow-y-auto madar-scroll">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {dict.diagnosticsTitle} ({diagnostics.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoFix}
                    disabled={fixing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium whitespace-nowrap"
                  >
                    {fixing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wrench className="w-3 h-3" />}
                    <span>{fixing ? dict.fixing : dict.autoFix}</span>
                  </button>
                </div>
                <div className="space-y-1 font-mono text-[11px] text-rose-800 dark:text-rose-200" dir="ltr">
                  {diagnostics.map((d, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => files[d.file] !== undefined && setActiveFile(d.file)}
                      className="block text-left w-full hover:underline"
                    >
                      [{d.severity}] {d.file}:{d.line}:{d.column} — {d.message}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Live Sandboxed Preview Pane + Runtime Console */}
        <section
          className={`${
            mobilePane === 'preview' ? 'flex' : 'hidden'
          } lg:flex flex-col flex-1 min-w-0 min-h-0 bg-slate-100 dark:bg-[#060A15]`}
        >
          {/* Preview toolbar */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-[#1E2A4A] bg-slate-50 dark:bg-[#0C1326] text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              {pages.length > 1 && (
                <select
                  value={activePage}
                  onChange={(e) => handleSwitchPage(e.target.value)}
                  className="h-7 px-2 rounded bg-white dark:bg-[#131C35] border border-slate-200 dark:border-[#243256] font-mono text-[11px] outline-none"
                  dir="ltr"
                >
                  {pages.map((pg) => (
                    <option key={pg} value={pg}>
                      /{pg}
                    </option>
                  ))}
                </select>
              )}
              <span className="font-mono text-[11px] text-slate-500 truncate" dir="ltr">
                {summary.livePath || `preview://${summary.slug}`}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowConsole((s) => !s)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] transition-colors ${
                  showConsole
                    ? 'bg-slate-900 dark:bg-[#1F2C52] text-white'
                    : runtimeErrors.length > 0
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-[#192442]'
                }`}
                title="Console"
              >
                <Terminal className="w-3.5 h-3.5" />
                {consoleLogs.length > 0 && <span className="font-mono tabular-nums">{consoleLogs.length}</span>}
              </button>

              {([
                { id: 'desktop', icon: Monitor, title: dict.desktop },
                { id: 'tablet', icon: Tablet, title: dict.tablet },
                { id: 'mobile', icon: Smartphone, title: dict.mobile },
              ] as const).map((vp) => {
                const Icon = vp.icon;
                return (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setViewport(vp.id)}
                    title={vp.title}
                    className={`p-1.5 rounded transition-colors ${
                      viewport === vp.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-[#192442]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setFullscreenPreview((f) => !f)}
                title={fullscreenPreview ? 'Exit fullscreen' : 'Fullscreen preview'}
                className="p-1.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-[#192442] hidden lg:inline-flex"
              >
                {fullscreenPreview ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={handleManualBuild}
                title={dict.refresh}
                className="p-1.5 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-[#192442]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${building ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-start justify-center p-2 overflow-auto">
            <div
              className={`w-full ${previewWidthClass} h-full rounded-lg overflow-hidden border border-slate-300 dark:border-[#1E2A4A] bg-white shadow-sm transition-all duration-200`}
            >
              <iframe
                key={iframeKey}
                title="Madar Studio Live Preview"
                srcDoc={previewHtml}
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                className="w-full h-full border-0 bg-white"
              />
            </div>
          </div>

          {/* Live Runtime Console Drawer */}
          {showConsole && (
            <div className="border-t border-slate-200 dark:border-[#1E2A4A] bg-[#070B18] text-slate-200 h-40 flex flex-col shrink-0">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#1E2A4A] text-[11px]">
                <span className="font-mono text-slate-400">
                  Console ({consoleLogs.length})
                </span>
                <div className="flex items-center gap-2">
                  {runtimeErrors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleFixRuntimeError(runtimeErrors[runtimeErrors.length - 1].text)}
                      disabled={chatBusy}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>{dict.autoFix}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConsoleLogs([])}
                    className="text-slate-400 hover:text-white"
                  >
                    {lang === 'ar' ? 'مسح' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowConsole(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto madar-scroll px-3 py-2 font-mono text-[11px] space-y-1" dir="ltr">
                {consoleLogs.length === 0 ? (
                  <p className="text-slate-500">
                    {lang === 'ar' ? 'لا توجد رسائل console حالياً.' : 'No console output yet.'}
                  </p>
                ) : (
                  consoleLogs.map((entry) => (
                    <div
                      key={entry.id}
                      className={`flex gap-2 ${
                        entry.level === 'runtime-error' || entry.level === 'error'
                          ? 'text-rose-400'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                      }`}
                    >
                      <span className="text-slate-600 shrink-0 tabular-nums">{entry.time}</span>
                      <span className="break-all whitespace-pre-wrap">{entry.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Quick File Switcher (Ctrl/Cmd + P) */}
      {showQuickOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowQuickOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-[#1E2A4A]">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                dir="ltr"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder={lang === 'ar' ? 'انتقال سريع إلى ملف...' : 'Jump to file...'}
                className="flex-1 bg-transparent text-sm font-mono text-slate-900 dark:text-white outline-none"
              />
              <button type="button" onClick={() => setShowQuickOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto madar-scroll py-1" dir="ltr">
              {quickFilteredFiles.map((fileKey) => (
                <button
                  key={fileKey}
                  type="button"
                  onClick={() => {
                    setActiveFile(fileKey);
                    setShowQuickOpen(false);
                    setMobilePane('code');
                  }}
                  className={`w-full flex items-center gap-2.5 px-4 py-2 text-xs font-mono text-left hover:bg-blue-600/15 ${
                    activeFile === fileKey ? 'text-blue-600 dark:text-sky-400 font-semibold' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                  <span className="truncate">{fileKey}</span>
                </button>
              ))}
              {quickFilteredFiles.length === 0 && (
                <p className="px-4 py-6 text-xs text-slate-500 text-center">No matching files</p>
              )}
            </div>
          </div>
        </div>
      )}

      {showPublish && (
        <PublishModal
          lang={lang}
          projectId={project.id}
          currentSlug={summary.slug}
          currentLivePath={summary.livePath}
          baseDomain={baseDomain}
          deployments={deployments}
          onClose={() => setShowPublish(false)}
          onPublished={({ summary: nextSum, deployments: nextDeps }) => {
            setSummary(nextSum);
            setDeployments(nextDeps);
            onSummaryUpdated(nextSum);
          }}
          onRedeployed={(nextSum, nextDeps) => {
            setSummary(nextSum);
            setDeployments(nextDeps);
            onSummaryUpdated(nextSum);
          }}
        />
      )}
    </div>
  );
}
