import React, { useMemo, useRef, useState } from 'react';
import { Search, WrapText, X } from 'lucide-react';
import type { Lang } from '../types';
import { t } from '../i18n';

interface CodeEditorProps {
  filename: string;
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  lang: Lang;
  errorLines?: number[];
}

interface Token {
  text: string;
  kind: 'plain' | 'comment' | 'string' | 'keyword' | 'tag' | 'number' | 'attr';
}

const JS_KEYWORDS = new Set([
  'import', 'export', 'default', 'from', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'new',
  'try', 'catch', 'finally', 'async', 'await', 'type', 'interface', 'extends',
  'implements', 'class', 'true', 'false', 'null', 'undefined', 'as', 'typeof',
]);

function tokenizeLine(line: string, ext: string): Token[] {
  if (!line) return [{ text: ' ', kind: 'plain' }];
  const trimmed = line.trimStart();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    (ext === 'html' && trimmed.startsWith('<!--'))
  ) {
    return [{ text: line, kind: 'comment' }];
  }

  const tokens: Token[] = [];
  const regex =
    ext === 'html'
      ? /(<\/?[a-zA-Z0-9-]+|\/?>|"[^"]*"|'[^']*'|\s+[a-zA-Z-:]+(?==)|<!--[\s\S]*?-->)/g
      : /("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|`([^`\\]|\\.)*`|\b\d+(\.\d+)?\b|\b[a-zA-Z_$][a-zA-Z0-9_$]*\b|\/\/.*$)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), kind: 'plain' });
    }
    const word = match[0];
    if (word.startsWith('//') || word.startsWith('<!--')) {
      tokens.push({ text: word, kind: 'comment' });
    } else if (word.startsWith('"') || word.startsWith("'") || word.startsWith('`')) {
      tokens.push({ text: word, kind: 'string' });
    } else if (ext === 'html' && (word.startsWith('<') || word === '>' || word === '/>')) {
      tokens.push({ text: word, kind: 'tag' });
    } else if (ext === 'html' && /^\s+[a-zA-Z-:]+$/.test(word)) {
      tokens.push({ text: word, kind: 'attr' });
    } else if (/^\d/.test(word)) {
      tokens.push({ text: word, kind: 'number' });
    } else if (JS_KEYWORDS.has(word)) {
      tokens.push({ text: word, kind: 'keyword' });
    } else {
      tokens.push({ text: word, kind: 'plain' });
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: 'plain' });
  }
  return tokens;
}

const TOKEN_CLASSES: Record<Token['kind'], string> = {
  plain: 'text-slate-800 dark:text-slate-200',
  comment: 'text-slate-400 dark:text-slate-500 italic',
  string: 'text-emerald-700 dark:text-emerald-400',
  keyword: 'text-violet-700 dark:text-violet-400',
  tag: 'text-blue-700 dark:text-sky-400',
  attr: 'text-indigo-700 dark:text-indigo-300',
  number: 'text-amber-700 dark:text-amber-400',
};

export function CodeEditor({
  filename,
  value,
  onChange,
  onSave,
  lang,
  errorLines = [],
}: CodeEditorProps) {
  const dict = t(lang);
  const [wrap, setWrap] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const ext = useMemo(() => {
    if (filename.endsWith('.html') || filename.endsWith('.htm') || filename.endsWith('.svg')) return 'html';
    if (filename.endsWith('.css')) return 'css';
    if (filename.endsWith('.json')) return 'json';
    return 'js';
  }, [filename]);

  const lines = useMemo(() => value.split('\n'), [value]);
  const errorSet = useMemo(() => new Set(errorLines), [errorLines]);

  const matchCount = useMemo(() => {
    if (!query.trim()) return 0;
    const lowerVal = value.toLowerCase();
    const lowerQ = query.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = lowerVal.indexOf(lowerQ, idx)) !== -1) {
      count += 1;
      idx += lowerQ.length;
    }
    return count;
  }, [value, query]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursor = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = value.slice(0, ta.selectionStart);
    const split = before.split('\n');
    setCursor({ line: split.length, col: split[split.length - 1].length + 1 });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setShowFind(true);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#090F20] overflow-hidden" dir="ltr">
      {/* Editor mini toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-[#1E2A4A] bg-slate-50 dark:bg-[#0C1326] text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono font-medium text-slate-800 dark:text-slate-100 truncate">
            {filename}
          </span>
          <span className="text-slate-400 tabular-nums whitespace-nowrap">
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="text-slate-400 tabular-nums whitespace-nowrap hidden sm:inline">
            {lines.length} lines
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowFind((s) => !s)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#192442] transition-colors whitespace-nowrap"
            title={dict.searchInFile}
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{lang === 'ar' ? 'بحث' : 'Find'}</span>
          </button>
          <button
            type="button"
            onClick={() => setWrap((w) => !w)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded transition-colors whitespace-nowrap ${
              wrap
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#192442]'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{dict.wrapText}</span>
          </button>
        </div>
      </div>

      {showFind && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-[#1E2A4A] bg-slate-100 dark:bg-[#101830] text-xs">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={dict.searchInFile}
            autoFocus
            className="flex-1 bg-white dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] rounded px-2.5 py-1 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
          />
          <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {query ? `${matchCount} match${matchCount === 1 ? '' : 'es'}` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setShowFind(false);
            }}
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label={dict.close}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Code viewport */}
      <div className="relative flex-1 flex overflow-hidden font-mono text-[13px] leading-[1.6]">
        {/* Line numbers gutter */}
        <div
          ref={gutterRef}
          className="w-12 shrink-0 select-none overflow-hidden py-3 px-2 text-right bg-slate-50 dark:bg-[#0B1123] border-r border-slate-200 dark:border-[#1E2A4A] text-slate-400 dark:text-slate-600 tabular-nums"
          aria-hidden="true"
        >
          {lines.map((_, i) => (
            <div
              key={i}
              className={`leading-[1.6] ${
                errorSet.has(i + 1) ? 'text-rose-500 font-semibold' : ''
              }`}
            >
              {i + 1}
            </div>
          ))}
        </div>

        {/* Highlight layer + transparent editable textarea */}
        <div className="relative flex-1 overflow-hidden">
          <div
            ref={preRef}
            aria-hidden="true"
            className={`absolute inset-0 py-3 px-4 overflow-hidden pointer-events-none select-none ${
              wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
            }`}
          >
            {lines.map((line, idx) => {
              const tokens = tokenizeLine(line, ext);
              const isErrorLine = errorSet.has(idx + 1);
              return (
                <div
                  key={idx}
                  className={isErrorLine ? 'bg-rose-500/10 -mx-4 px-4' : ''}
                >
                  {tokens.map((tok, ti) => (
                    <span key={ti} className={TOKEN_CLASSES[tok.kind]}>
                      {tok.text}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              updateCursor();
            }}
            onScroll={syncScroll}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className={`relative z-10 w-full h-full py-3 px-4 bg-transparent text-transparent caret-blue-600 dark:caret-sky-400 outline-none resize-none madar-scroll ${
              wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-auto'
            }`}
          />
        </div>
      </div>
    </div>
  );
}
