import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Github, Layers, Loader2, Mail, Phone } from 'lucide-react';
import type { Lang, ProjectStack, TemplateItem } from '../types';
import { t } from '../i18n';

interface HomeViewProps {
  lang: Lang;
  templates: TemplateItem[];
  isGenerating: boolean;
  genProgress: string | null;
  genError: string | null;
  onGenerate: (prompt: string, stack: ProjectStack) => void;
  onUseTemplate: (templateId: string) => void;
  onOpenGithubImport: () => void;
}

const HERO_IMAGE = '/src/assets/images/madar_hero_orbital_1798087792629.jpg';

const SAMPLE_PROMPTS_AR = [
  'موقع شركة هندسة معمارية متعدد الصفحات مع معرض أعمال وحجز استشارة',
  'متجر كتب إلكتروني مع بحث وتصفية التصنيفات وسلة مشتريات فورية',
  'لوحة متابعة مصروفات شخصية (React + TypeScript) مع رسوم وتلخيص شهري',
];

const SAMPLE_PROMPTS_EN = [
  'Multi-page architecture studio website with portfolio showcase and consultation form',
  'Online bookstore with category filters, live search, and interactive shopping cart',
  'Personal expense tracker app in React + TypeScript with monthly totals',
];

export function HomeView({
  lang,
  templates,
  isGenerating,
  genProgress,
  genError,
  onGenerate,
  onUseTemplate,
  onOpenGithubImport,
}: HomeViewProps) {
  const dict = t(lang);
  const [prompt, setPrompt] = useState('');
  const [stack, setStack] = useState<ProjectStack>('multipage');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedTemplates, setFailedTemplates] = useState<Record<string, boolean>>({});

  const samples = lang === 'ar' ? SAMPLE_PROMPTS_AR : SAMPLE_PROMPTS_EN;
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 6 || isGenerating) return;
    onGenerate(prompt.trim(), stack);
  };

  return (
    <div className="w-full">
      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-14 lg:pt-14 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          {/* Prompt builder column */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs sm:text-sm font-medium text-blue-600 dark:text-sky-400 mb-3">
              {dict.heroKicker}
            </p>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.2] text-balance mb-4">
              {dict.heroTitle}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl mb-7">
              {dict.heroSubtitle}
            </p>

            {/* Primary AI Builder Input */}
            <form
              onSubmit={handleSubmit}
              className="rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] p-4 shadow-sm"
            >
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                disabled={isGenerating}
                placeholder={dict.promptPlaceholder}
                className="w-full bg-transparent text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none outline-none leading-relaxed"
              />

              <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#1E2A4A] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="stack-select">Stack</label>
                  <select
                    id="stack-select"
                    value={stack}
                    onChange={(e) => setStack(e.target.value as ProjectStack)}
                    disabled={isGenerating}
                    className="h-10 px-3 rounded-lg bg-slate-100 dark:bg-[#131C35] border border-slate-200 dark:border-[#243256] text-xs sm:text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                  >
                    {(Object.keys(dict.stackLabels) as ProjectStack[]).map((key) => (
                      <option key={key} value={key}>
                        {dict.stackLabels[key]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={onOpenGithubImport}
                    disabled={isGenerating}
                    className="h-10 inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-200 dark:border-[#243256] text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16203B] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Github className="w-4 h-4" />
                    <span>{dict.importGithub}</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isGenerating || prompt.trim().length < 6}
                  className="h-10 inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{dict.generating}</span>
                    </>
                  ) : (
                    <>
                      <span>{dict.buildWithAI}</span>
                      <ArrowIcon className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>

              {isGenerating && genProgress && (
                <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-[#1E2A4A] flex items-center gap-2 text-xs text-blue-600 dark:text-sky-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{genProgress}</span>
                </div>
              )}

              {genError && (
                <p className="mt-3 text-xs sm:text-sm text-rose-600 dark:text-rose-400">
                  {genError}
                </p>
              )}
            </form>

            {/* Quick suggestion prompts as clean text buttons */}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              {samples.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(s)}
                  className="text-start hover:text-blue-600 dark:hover:text-sky-400 underline underline-offset-4 decoration-slate-300 dark:decoration-slate-700 transition-colors"
                >
                  {s.length > 52 ? `${s.slice(0, 52)}...` : s}
                </button>
              ))}
            </div>
          </div>

          {/* Architectural hero visual */}
          <div className="lg:col-span-5 flex">
            <div className="relative w-full min-h-[260px] lg:min-h-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#1E2A4A] bg-[#070B18]">
              {!heroImgFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt="Madar Studio orbital architecture visual"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#0B122A] via-[#151D40] to-[#0A1024]">
                  <Layers className="w-16 h-16 text-blue-400/70" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#070B18]/85 via-transparent to-transparent" />
              <div className="absolute bottom-5 inset-x-5 text-white">
                <p className="text-xs text-sky-300 mb-1">
                  {lang === 'ar' ? 'مسار حقيقي بالكامل' : 'Full real execution pipeline'}
                </p>
                <p className="text-sm font-medium leading-snug">
                  {lang === 'ar'
                    ? 'ملفات حقيقية · بناء معزول عبر esbuild · نشر فوري على /site/:slug'
                    : 'Real files · isolated esbuild builds · instant hosting on /site/:slug'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow 4-step strip */}
      <section className="border-y border-slate-200 dark:border-[#1E2A4A] bg-white/60 dark:bg-[#0B1122]/60">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mb-8">
            {dict.workflowTitle}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {[
              { title: dict.step1Title, desc: dict.step1Desc },
              { title: dict.step2Title, desc: dict.step2Desc },
              { title: dict.step3Title, desc: dict.step3Desc },
              { title: dict.step4Title, desc: dict.step4Desc },
            ].map((item, i) => (
              <div key={i} className="space-y-2">
                <h3 className="text-sm font-semibold text-blue-600 dark:text-sky-400">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Starter Templates */}
      <section className="max-w-7xl mx-auto px-5 sm:px-8 py-14">
        <div className="mb-8">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mb-2">
            {dict.templatesTitle}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {dict.templatesSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {templates.map((tpl) => (
            <article
              key={tpl.id}
              className="flex flex-col rounded-xl overflow-hidden bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] transition-colors hover:border-blue-500/60"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-900">
                {!failedTemplates[tpl.id] ? (
                  <img
                    src={tpl.image}
                    alt={lang === 'ar' ? tpl.titleAr : tpl.titleEn}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedTemplates((prev) => ({ ...prev, [tpl.id]: true }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#0F172A] to-[#1E1B4B]">
                    <Layers className="w-10 h-10 text-blue-400/70" />
                  </div>
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  {dict.stackLabels[tpl.stack]}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {tpl.fileCount} {dict.filesLabel}
                  </span>
                </p>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-2">
                  {lang === 'ar' ? tpl.titleAr : tpl.titleEn}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5 flex-1">
                  {lang === 'ar' ? tpl.descriptionAr : tpl.descriptionEn}
                </p>
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl.id)}
                  className="h-10 w-full rounded-lg border border-slate-300 dark:border-[#293A63] hover:bg-blue-600 hover:border-blue-600 hover:text-white text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors"
                >
                  {dict.useTemplate}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Authentic Ownership Footer */}
      <footer className="border-t border-slate-200 dark:border-[#1E2A4A] bg-white dark:bg-[#090E1D]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4 text-sm text-slate-600 dark:text-slate-400">
          <div className="space-y-1">
            <p className="font-semibold text-slate-900 dark:text-white">
              {dict.footerOrg}
            </p>
            <p className="text-xs">{dict.footerRights}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm">
            <a
              href="mailto:ahmedhafiz7799@gmail.com"
              className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-sky-400 transition-colors"
              dir="ltr"
            >
              <Mail className="w-4 h-4" />
              <span>ahmedhafiz7799@gmail.com</span>
            </a>
            <a
              href="https://wa.me/249925605381"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-sky-400 transition-colors tabular-nums"
              dir="ltr"
            >
              <Phone className="w-4 h-4" />
              <span>0925605381</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
