export type Lang = 'ar' | 'en';
export type Theme = 'dark' | 'light';
export type ViewMode = 'home' | 'workspace' | 'dashboard' | 'domains';
export type ProjectStack = 'html' | 'react-ts' | 'multipage' | 'nextjs-style';
export type ProjectStatus = 'draft' | 'building' | 'published' | 'error';

export interface UserInfo {
  id: string;
  name: string;
  email: string;
  isGuest: boolean;
  createdAt: string;
}

export interface TemplateItem {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  stack: ProjectStack;
  image: string;
  fileCount: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  stack: ProjectStack;
  status: ProjectStatus;
  activeVersion: number;
  publishedVersion: number | null;
  lastPublishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  fileCount: number;
  assetCount: number;
  visitCount: number;
  livePath: string | null;
  subdomainHost: string;
  customDomainsCount: number;
  lastErrorSummary: string | null;
}

export interface BuildDiagnostic {
  file: string;
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface BuildRecord {
  id: string;
  projectId: string;
  projectName?: string;
  version: number;
  status: 'success' | 'failed';
  durationMs: number;
  bundleSizeBytes: number;
  fileCount: number;
  trigger: 'manual' | 'publish' | 'ai-edit' | 'rollback' | 'autofix';
  createdAt: string;
  logs: string[];
  diagnostics: BuildDiagnostic[];
  commitSummary: string;
}

export interface RevisionMeta {
  id: string;
  version: number;
  summary: string;
  source: 'initial' | 'ai' | 'manual' | 'autofix' | 'rollback' | 'import' | 'asset';
  createdAt: string;
  fileCount: number;
}

export interface ProjectAsset {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  changedFiles?: string[];
  buildStatus?: 'success' | 'failed';
}

export interface DeploymentRecord {
  id: string;
  projectId: string;
  slug: string;
  version: number;
  buildId: string;
  createdAt: string;
  bundleSizeBytes: number;
  fileCount: number;
  entryFile: string;
  pages: string[];
  isActive: boolean;
}

export interface CustomDomainRecord {
  id: string;
  projectId: string;
  projectName?: string;
  projectSlug?: string;
  expectedSubdomain?: string;
  hostname: string;
  verificationToken: string;
  status: 'pending_dns' | 'verified' | 'error';
  sslStatus: 'awaiting_dns' | 'proxy_managed' | 'active';
  lastCheckedAt: string | null;
  lastError: string | null;
  resolvedRecords: {
    cname: string[];
    txt: string[];
    a: string[];
  };
  createdAt: string;
}

export interface ProjectDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  stack: ProjectStack;
  status: ProjectStatus;
  activeVersion: number;
  publishedVersion: number | null;
  lastPublishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  files: Record<string, string>;
  assets: ProjectAsset[];
  chatHistory: ChatMessage[];
  lastErrorSummary: string | null;
  summary: ProjectSummary;
}

export interface DashboardOverview {
  stats: {
    totalProjects: number;
    publishedCount: number;
    errorCount: number;
    buildingCount: number;
    totalVisits: number;
    totalBuilds: number;
    customDomainsCount: number;
  };
  visitSeries: Array<{ date: string; label: string; visits: number }>;
  recentBuilds: BuildRecord[];
  projects: ProjectSummary[];
  domains: CustomDomainRecord[];
}
