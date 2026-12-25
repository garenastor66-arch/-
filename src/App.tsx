import { useCallback, useEffect, useState } from 'react';
import { Languages, Loader2, Moon, Sun, User } from 'lucide-react';
import type {
  BuildDiagnostic,
  DashboardOverview,
  DeploymentRecord,
  Lang,
  ProjectDetail,
  ProjectStack,
  ProjectSummary,
  RevisionMeta,
  TemplateItem,
  Theme,
  UserInfo,
  ViewMode,
} from './types';
import { apiRequest, setAuthToken, streamSsePost } from './api';
import { syncProjectSummaryToFirestore, testConnection } from './firebase';
import { t } from './i18n';
import { BrandMark } from './components/BrandMark';
import { HomeView } from './components/HomeView';
import { WorkspaceView } from './components/WorkspaceView';
import { DashboardView } from './components/DashboardView';
import { DomainsView } from './components/DomainsView';
import { AuthModal } from './components/AuthModal';
import { GitHubImportModal } from './components/GitHubImportModal';

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [theme, setTheme] = useState<Theme>('dark');
  const [view, setView] = useState<ViewMode>('home');

  const [user, setUser] = useState<UserInfo | null>(null);
  const [baseDomain, setBaseDomain] = useState('madarstudio.app');
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  const [activeProject, setActiveProject] = useState<{
    project: ProjectDetail;
    revisions: RevisionMeta[];
    deployments: DeploymentRecord[];
    previewHtml: string;
    pages: string[];
    diagnostics: BuildDiagnostic[];
  } | null>(null);

  const [openingProject, setOpeningProject] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const [showAuth, setShowAuth] = useState(false);
  const [showGithub, setShowGithub] = useState(false);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const dict = t(lang);

  // Sync HTML direction, language, and Tailwind dark class
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const ensureSession = useCallback(async (): Promise<UserInfo> => {
    const me = await apiRequest<{ user: UserInfo | null }>('/api/auth/me');
    if (me.user) {
      setUser(me.user);
      return me.user;
    }
    const guest = await apiRequest<{ user: UserInfo; token?: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ name: lang === 'ar' ? 'مطور مدار' : 'Madar Builder' }),
    });
    if (guest.token) setAuthToken(guest.token);
    setUser(guest.user);
    return guest.user;
  }, [lang]);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      await ensureSession();
      const data = await apiRequest<DashboardOverview>('/api/dashboard/overview');
      setOverview(data);
    } catch {
      // Ignored until authenticated
    } finally {
      setLoadingOverview(false);
    }
  }, [ensureSession]);

  // Initial load: meta, templates, auth status, and Firestore connection check
  useEffect(() => {
    void testConnection();
    (async () => {
      try {
        const [meta, tplRes, me] = await Promise.all([
          apiRequest<{ baseDomain: string }>('/api/meta'),
          apiRequest<{ templates: TemplateItem[] }>('/api/templates'),
          apiRequest<{ user: UserInfo | null }>('/api/auth/me'),
        ]);
        if (meta.baseDomain) setBaseDomain(meta.baseDomain);
        setTemplates(tplRes.templates || []);
        if (me.user) {
          setUser(me.user);
        }
      } catch {
        // Keep safe defaults
      }
    })();
  }, []);

  useEffect(() => {
    if (view === 'dashboard' || view === 'domains') {
      loadOverview();
    }
  }, [view, loadOverview]);

  const openProjectById = async (projectId: string) => {
    setOpeningProject(true);
    try {
      await ensureSession();
      const data = await apiRequest<{
        project: ProjectDetail;
        revisions: RevisionMeta[];
        deployments: DeploymentRecord[];
        previewHtml: string;
        pages: string[];
        latestDiagnostics: BuildDiagnostic[];
      }>(`/api/projects/${encodeURIComponent(projectId)}`);
      setActiveProject({
        project: data.project,
        revisions: data.revisions,
        deployments: data.deployments,
        previewHtml: data.previewHtml,
        pages: data.pages,
        diagnostics: data.latestDiagnostics || [],
      });
      setView('workspace');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Failed to open project');
    } finally {
      setOpeningProject(false);
    }
  };

  const handleGenerate = async (prompt: string, stack: ProjectStack) => {
    setGenError(null);
    setGenerating(true);
    setGenProgress(lang === 'ar' ? 'تحليل الطلب وتهيئة بيئة البناء...' : 'Analyzing request & preparing studio...');
    try {
      await ensureSession();
      const res = await streamSsePost<{
        project: ProjectDetail;
        previewHtml: string;
        pages: string[];
      }>(
        '/api/projects/generate-stream',
        { prompt, stack, lang },
        (ev) => {
          if (ev.message) setGenProgress(ev.message);
        }
      );
      await openProjectById(res.project.id);
      loadOverview();
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setGenerating(false);
      setGenProgress(null);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    setGenError(null);
    setGenerating(true);
    try {
      await ensureSession();
      const res = await apiRequest<{ project: ProjectDetail }>('/api/projects/from-template', {
        method: 'POST',
        body: JSON.stringify({ templateId, lang }),
      });
      await openProjectById(res.project.id);
      loadOverview();
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Template creation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleGithubImport = async (repoUrl: string) => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      await ensureSession();
      const res = await apiRequest<{ project: ProjectDetail }>('/api/projects/import-github', {
        method: 'POST',
        body: JSON.stringify({ repoUrl }),
      });
      setShowGithub(false);
      await openProjectById(res.project.id);
      loadOverview();
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setGithubBusy(false);
    }
  };

  const handleClone = async (projectId: string) => {
    await apiRequest(`/api/projects/${encodeURIComponent(projectId)}/clone`, { method: 'POST' });
    loadOverview();
  };

  const handleDelete = (projectId: string) => {
    setPendingDeleteId(projectId);
  };

  const confirmDeleteProject = async () => {
    if (!pendingDeleteId) return;
    const projectId = pendingDeleteId;
    setPendingDeleteId(null);
    await apiRequest(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    if (activeProject?.project.id === projectId) {
      setActiveProject(null);
      setView('dashboard');
    }
    loadOverview();
  };

  const handleRename = async (projectId: string, newName: string) => {
    const res = await apiRequest<{ summary: ProjectSummary }>(
      `/api/projects/${encodeURIComponent(projectId)}/rename`,
      { method: 'PATCH', body: JSON.stringify({ name: newName }) }
    );
    if (activeProject?.project.id === projectId) {
      setActiveProject((prev) =>
        prev
          ? {
              ...prev,
              project: { ...prev.project, name: res.summary.name, summary: res.summary },
            }
          : prev
      );
    }
    loadOverview();
  };

  const handleSummaryUpdated = (summary: ProjectSummary) => {
    void syncProjectSummaryToFirestore(summary).catch(() => {});
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            projects: prev.projects.map((p) => (p.id === summary.id ? summary : p)),
          }
        : prev
    );
    setActiveProject((prev) =>
      prev && prev.project.id === summary.id
        ? { ...prev, project: { ...prev.project, summary, status: summary.status } }
        : prev
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FC] text-[#0B1224] dark:bg-[#070B18] dark:text-[#EEF2FF]">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-[57px] border-b border-slate-200 dark:border-[#1E2A4A] bg-white/95 dark:bg-[#090F20]/95 backdrop-blur">
        <div className="h-full max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-start"
          >
            <BrandMark className="w-6 h-6 shrink-0" />
            <span
              className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {dict.brand}
            </span>
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {([
              { id: 'home', label: dict.navHome },
              { id: 'dashboard', label: dict.navDashboard },
              { id: 'domains', label: dict.navDomains },
              ...(activeProject ? [{ id: 'workspace' as ViewMode, label: dict.navWorkspace }] : []),
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  view === item.id
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Language, Theme & Account Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
              className="h-9 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#141E38] whitespace-nowrap"
              title={lang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
            >
              <Languages className="w-4 h-4" />
              <span>{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#141E38]"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowAuth(true)}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-slate-900 dark:bg-[#15203E] hover:bg-blue-600 dark:hover:bg-blue-600 text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              <User className="w-3.5 h-3.5" />
              <span className="hidden sm:inline max-w-[110px] truncate">
                {user && !user.isGuest ? user.name : dict.account}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom-Compact Nav Bar */}
      <div className="flex md:hidden items-center justify-around border-b border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#0B1122] px-2 py-1.5 text-xs">
        {([
          { id: 'home', label: dict.navHome },
          { id: 'dashboard', label: dict.navDashboard },
          { id: 'domains', label: dict.navDomains },
          ...(activeProject ? [{ id: 'workspace' as ViewMode, label: dict.navWorkspace }] : []),
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`px-3 py-1 rounded-md font-medium whitespace-nowrap ${
              view === item.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col">
        {openingProject ? (
          <div className="flex-1 flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          </div>
        ) : view === 'home' ? (
          <HomeView
            lang={lang}
            templates={templates}
            isGenerating={generating}
            genProgress={genProgress}
            genError={genError}
            onGenerate={handleGenerate}
            onUseTemplate={handleUseTemplate}
            onOpenGithubImport={() => {
              setGithubError(null);
              setShowGithub(true);
            }}
          />
        ) : view === 'workspace' && activeProject ? (
          <WorkspaceView
            lang={lang}
            baseDomain={baseDomain}
            project={activeProject.project}
            initialRevisions={activeProject.revisions}
            initialDeployments={activeProject.deployments}
            initialPreviewHtml={activeProject.previewHtml}
            initialPages={activeProject.pages}
            initialDiagnostics={activeProject.diagnostics}
            onSummaryUpdated={handleSummaryUpdated}
          />
        ) : view === 'dashboard' ? (
          <DashboardView
            lang={lang}
            overview={overview}
            loading={loadingOverview}
            onOpenProject={openProjectById}
            onCloneProject={handleClone}
            onDeleteProject={handleDelete}
            onRenameProject={handleRename}
            onNewProject={() => setView('home')}
            onOpenGithubImport={() => {
              setGithubError(null);
              setShowGithub(true);
            }}
          />
        ) : (
          <DomainsView
            lang={lang}
            baseDomain={baseDomain}
            projects={overview?.projects || []}
            domains={overview?.domains || []}
            onRefresh={loadOverview}
          />
        )}
      </main>

      {showAuth && (
        <AuthModal
          lang={lang}
          user={user}
          onClose={() => setShowAuth(false)}
          onAuthChange={(nextUser) => {
            setUser(nextUser);
            setActiveProject(null);
            setOverview(null);
            if (nextUser) loadOverview();
            else setView('home');
          }}
        />
      )}

      {showGithub && (
        <GitHubImportModal
          lang={lang}
          busy={githubBusy}
          error={githubError}
          onClose={() => setShowGithub(false)}
          onImport={handleGithubImport}
        />
      )}

      {pendingDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] p-6 shadow-2xl space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {dict.delete}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {dict.confirmDelete}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteId(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-[#243256] text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {dict.cancel}
              </button>
              <button
                type="button"
                onClick={confirmDeleteProject}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                {dict.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
