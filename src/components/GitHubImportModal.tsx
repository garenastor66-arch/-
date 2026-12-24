import React, { useState } from 'react';
import { Github, Loader2, X } from 'lucide-react';
import type { Lang } from '../types';
import { t } from '../i18n';

interface GitHubImportModalProps {
  lang: Lang;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onImport: (repoUrl: string) => void;
}

export function GitHubImportModal({
  lang,
  busy,
  error,
  onClose,
  onImport,
}: GitHubImportModalProps) {
  const dict = t(lang);
  const [url, setUrl] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    onImport(url.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Github className="w-5 h-5 text-slate-900 dark:text-white" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {dict.githubModalTitle}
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

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
          {dict.githubModalDesc}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="url"
            dir="ltr"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://github.com/username/repository"
            className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
          />

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-[#243256] text-sm text-slate-700 dark:text-slate-200"
            >
              {dict.cancel}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-10 inline-flex items-center gap-2 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{busy ? dict.importing : dict.importNow}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
