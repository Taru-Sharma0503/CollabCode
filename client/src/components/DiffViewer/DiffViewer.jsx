import React, { useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import * as Diff from 'diff';
import { Columns, AlignJustify } from 'lucide-react';
import { defineCollabTheme, useCollabTheme } from '../Editor/theme';

function detectLanguage(fileName = '') {
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'js':
    case 'jsx':
    case 'mjs':
      return 'javascript';
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
      return 'css';
    case 'json':
      return 'json';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'py':
      return 'python';
    default:
      return 'javascript';
  }
}

export default function DiffViewer({
  oldCode = '',
  newCode = '',
  fileName = 'File',
  language = null,
  status = 'modified'
}) {
  const [viewMode, setViewMode] = useState('split'); // 'split' or 'unified'
  const editorTheme = useCollabTheme();

  // Calculate change stats
  const lineDiff = Diff.diffLines(oldCode, newCode);
  const additions = lineDiff.reduce((acc, part) => (part.added ? acc + (part.count || 0) : acc), 0);
  const deletions = lineDiff.reduce((acc, part) => (part.removed ? acc + (part.count || 0) : acc), 0);

  const statusLabel = status === 'added' ? 'added' : status === 'deleted' ? 'deleted' : 'modified';
  const statusColor = status === 'added' ? 'text-success' : status === 'deleted' ? 'text-error' : 'text-warning';

  const viewBtn = (mode) =>
    `h-6 px-2 rounded-[2px] inline-flex items-center gap-1.5 text-[11px] transition-colors ${
      viewMode === mode ? 'bg-bg-raised text-text-main' : 'text-text-faint hover:text-text-main'
    }`;

  return (
    <div className="flex flex-col h-full bg-bg-editor font-mono text-xs overflow-hidden">
      <div className="flex items-center justify-between gap-3 h-10 px-3 border-b border-border bg-bg-card text-text-muted select-none">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-text-main text-xs truncate">{fileName}</span>
          <span className={`text-2xs ${statusColor}`}>{statusLabel}</span>
          <span className="text-2xs tabular-nums">
            <span className="text-success">+{additions}</span> <span className="text-error">−{deletions}</span>
          </span>
        </div>

        <div className="flex items-center p-0.5 rounded-[3px] border border-border bg-bg-main font-sans" role="tablist" aria-label="Diff layout">
          <button role="tab" aria-selected={viewMode === 'split'} onClick={() => setViewMode('split')} className={viewBtn('split')} title="Side-by-side view">
            <Columns className="w-3.5 h-3.5" /> Split
          </button>
          <button role="tab" aria-selected={viewMode === 'unified'} onClick={() => setViewMode('unified')} className={viewBtn('unified')} title="Inline unified view">
            <AlignJustify className="w-3.5 h-3.5" /> Unified
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden relative">
        <DiffEditor
          key={`${fileName}-${viewMode}`}
          height="100%"
          original={oldCode}
          modified={newCode}
          language={language || detectLanguage(fileName)}
          theme={editorTheme}
          beforeMount={defineCollabTheme}
          options={{
            readOnly: true,
            renderSideBySide: viewMode === 'split',
            minimap: { enabled: false },
            fontSize: 13,
            lineHeight: 20,
            fontFamily: "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            wordWrap: 'on',
            renderIndicators: true,
            lineNumbersMinChars: 3,
            diffCodeLens: true
          }}
        />
      </div>
    </div>
  );
}
