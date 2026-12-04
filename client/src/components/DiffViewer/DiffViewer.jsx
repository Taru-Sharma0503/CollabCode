import React, { useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import * as Diff from 'diff';
import { Columns, AlignJustify, FileCode } from 'lucide-react';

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

  // Calculate change stats
  const lineDiff = Diff.diffLines(oldCode, newCode);
  const additions = lineDiff.reduce((acc, part) => (part.added ? acc + (part.count || 0) : acc), 0);
  const deletions = lineDiff.reduce((acc, part) => (part.removed ? acc + (part.count || 0) : acc), 0);

  const statusBadge =
    status === 'added' ? (
      <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-950 text-emerald-400 font-bold border border-emerald-800">
        ADDED
      </span>
    ) : status === 'deleted' ? (
      <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-950 text-rose-400 font-bold border border-rose-800">
        DELETED
      </span>
    ) : (
      <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-950 text-amber-400 font-bold border border-amber-800">
        MODIFIED
      </span>
    );

  return (
    <div className="flex flex-col h-full bg-bg-editor font-mono text-xs overflow-hidden border border-border rounded-surface">
      {/* Header Toolbar */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-bg-card text-text-muted select-none">
        <div className="flex items-center space-x-2">
          <FileCode className="w-4 h-4 text-accent" />
          <span className="font-semibold text-text-main text-xs">{fileName}</span>
          {statusBadge}
          <div className="flex items-center space-x-1.5 text-[11px] font-sans pl-2 border-l border-border">
            <span className="text-emerald-400 font-semibold">+{additions}</span>
            <span className="text-rose-400 font-semibold">-{deletions}</span>
          </div>
        </div>

        <div className="flex items-center space-x-1 font-sans">
          <button
            onClick={() => setViewMode('split')}
            className={`px-2 py-1 rounded flex items-center space-x-1 text-xs transition-colors ${
              viewMode === 'split' ? 'bg-accent/20 text-accent font-semibold border border-accent/40' : 'hover:text-text-main text-text-muted'
            }`}
            title="Side-by-side view"
          >
            <Columns className="w-3.5 h-3.5" />
            <span>Split</span>
          </button>
          <button
            onClick={() => setViewMode('unified')}
            className={`px-2 py-1 rounded flex items-center space-x-1 text-xs transition-colors ${
              viewMode === 'unified' ? 'bg-accent/20 text-accent font-semibold border border-accent/40' : 'hover:text-text-main text-text-muted'
            }`}
            title="Inline unified view"
          >
            <AlignJustify className="w-3.5 h-3.5" />
            <span>Unified</span>
          </button>
        </div>
      </div>

      {/* Monaco DiffEditor */}
      <div className="flex-1 overflow-hidden relative">
        <DiffEditor
          key={`${fileName}-${viewMode}`}
          height="100%"
          original={oldCode}
          modified={newCode}
          language={language || detectLanguage(fileName)}
          theme="vs-dark"
          options={{
            readOnly: true,
            renderSideBySide: viewMode === 'split',
            minimap: { enabled: true },
            fontSize: 13,
            fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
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
