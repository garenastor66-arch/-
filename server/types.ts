export type ProjectStack = 'html' | 'react-ts' | 'multipage' | 'nextjs-style';

export type ProjectStatus = 'draft' | 'building' | 'published' | 'error';

export type BuildStepStatus = 'pending' | 'running' | 'ok' | 'warning' | 'error';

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

export interface RevisionSnapshot {
  id: string;
  projectId: string;
  version: number;
  summary: string;
  source: 'initial' | 'ai' | 'manual' | 'autofix' | 'rollback' | 'import' | 'asset';
  createdAt: string;
  files: Record<string, string>;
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

export interface VisitEvent {
  id: string;
  projectId: string;
  slug: string;
  path: string;
  timestamp: string;
  device: 'desktop' | 'mobile' | 'tablet';
  referrer: string;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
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
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string | null;
  isGuest: boolean;
  createdAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface DatabaseState {
  users: UserRecord[];
  sessions: SessionRecord[];
  projects: ProjectRecord[];
  revisions: RevisionSnapshot[];
  builds: BuildRecord[];
  deployments: DeploymentRecord[];
  domains: CustomDomainRecord[];
  visits: VisitEvent[];
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  isGuest: boolean;
  createdAt: string;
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
