import React, { useEffect, useRef, useState } from 'react';
import { RotateCw, Square, Trash2 } from 'lucide-react';
import { PREVIEW_MESSAGE_SOURCE } from '../../services/webPreview';

export default function ExecutionPanel({
  execution = null,
  outputChunks = [],
  isExecuting = false,
  stdinValue = '',
  onStdinChange,
  onCancel,
  onClear,
  // Web page preview (HTML/CSS/JS workspaces): { document, title, key } or null
  preview = null,
  onPreviewOutput
}) {
  const [activeTab, setActiveTab] = useState('output'); // 'output', 'stdin', 'preview'
  const [reloadCount, setReloadCount] = useState(0);
  const previewFrameRef = useRef(null);

  // A new preview (Run on a web page) brings its tab to the front.
  useEffect(() => {
    if (preview) setActiveTab('preview');
    else setActiveTab((tab) => (tab === 'preview' ? 'output' : tab));
  }, [preview?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Console output from the previewed page (see the bridge in services/webPreview.js).
  useEffect(() => {
    if (!preview) return undefined;
    const onMessage = (event) => {
      const frame = previewFrameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const msg = event.data;
      if (msg?.source !== PREVIEW_MESSAGE_SOURCE || typeof msg.text !== 'string') return;
      onPreviewOutput?.(msg.stream === 'stderr' ? 'stderr' : 'stdout', msg.text);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [preview, onPreviewOutput]);

  const getStatus = () => {
    if (!execution) return null;
    const map = {
      preview: { dot: 'bg-success', text: 'text-text-muted', label: 'live preview' },
      preparing: { dot: 'bg-accent animate-caret', text: 'text-text-muted', label: 'loading python…' },
      running: { dot: 'bg-accent animate-caret', text: 'text-text-muted', label: 'running' },
      completed: { dot: 'bg-success', text: 'text-success', label: `exit ${execution.exitCode ?? 0}` },
      failed: { dot: 'bg-error', text: 'text-error', label: execution.exitCode != null ? `exit ${execution.exitCode}` : 'failed' },
      timed_out: { dot: 'bg-error', text: 'text-error', label: 'timed out (5s limit)' },
      cancelled: { dot: 'bg-text-faint', text: 'text-text-faint', label: 'cancelled' }
    };
    const st = map[execution.status];
    if (!st) return null;
    return (
      <span className={`inline-flex items-center gap-1.5 ${st.text}`} role="status">
        <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
        {st.label}
      </span>
    );
  };

  const tabCls = (active) =>
    `relative h-9 px-1 transition-colors ${
      active ? 'text-text-main after:absolute after:inset-x-0 after:-bottom-px after:h-[2px] after:bg-accent' : 'text-text-faint hover:text-text-main'
    }`;

  return (
    <div className={`${activeTab === 'preview' ? 'h-[45vh] min-h-56' : 'h-56'} shrink-0 border-t border-border bg-bg-editor flex flex-col font-mono text-xs`}>
      <div className="flex items-center justify-between pl-3 pr-2 border-b border-border bg-bg-main text-2xs select-none">
        <div className="flex items-center gap-4" role="tablist" aria-label="Console">
          <button role="tab" aria-selected={activeTab === 'output'} onClick={() => setActiveTab('output')} className={tabCls(activeTab === 'output')}>
            OUTPUT
          </button>
          <button role="tab" aria-selected={activeTab === 'stdin'} onClick={() => setActiveTab('stdin')} className={tabCls(activeTab === 'stdin')}>
            STDIN{stdinValue ? <span className="ml-1 text-accent-fg">●</span> : null}
          </button>
          {preview && (
            <button role="tab" aria-selected={activeTab === 'preview'} onClick={() => setActiveTab('preview')} className={tabCls(activeTab === 'preview')}>
              PREVIEW
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 text-text-faint">
          {getStatus()}

          {execution?.duration !== undefined && execution.duration !== null && (
            <span className="tabular-nums">{execution.duration}ms</span>
          )}

          {preview && activeTab === 'preview' && (
            <button
              onClick={() => setReloadCount((n) => n + 1)}
              title="Reload preview"
              aria-label="Reload preview"
              className="p-1 rounded-[3px] text-text-faint hover:text-text-main hover:bg-bg-raised transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}

          {isExecuting && (
            <button
              onClick={onCancel}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-[3px] border border-error/50 text-error hover:bg-error hover:text-bg-main transition-colors"
            >
              <Square className="w-3 h-3" />
              stop
            </button>
          )}

          <button
            onClick={onClear}
            title="Clear output"
            aria-label="Clear output"
            className="p-1 rounded-[3px] text-text-faint hover:text-text-main hover:bg-bg-raised transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Opaque-origin sandbox: the page can run scripts and show dialogs, but can't reach this
          app's cookies, storage or tokens. Kept mounted while hidden so the page keeps its state. */}
      {preview && (
        <iframe
          key={preview.key + '-' + reloadCount}
          ref={previewFrameRef}
          title={preview.title || 'Preview'}
          sandbox="allow-scripts allow-modals allow-forms"
          srcDoc={preview.document}
          className={`flex-1 w-full bg-white border-0 ${activeTab === 'preview' ? '' : 'hidden'}`}
        />
      )}

      <div className={`flex-1 overflow-y-auto px-4 py-3 text-text-main whitespace-pre-wrap leading-relaxed ${activeTab === 'preview' ? 'hidden' : ''}`}>
        {activeTab === 'output' || activeTab === 'preview' ? (
          outputChunks.length === 0 ? (
            <span className="text-text-faint select-none">
              <span className="text-text-muted">$</span> press Run to execute the active file in the sandbox
              <span className="inline-block w-[7px] h-[13px] -mb-[2px] ml-1 bg-text-faint animate-caret" />
            </span>
          ) : (
            outputChunks.map((chunk, idx) => (
              <span key={idx} className={chunk.stream === 'stderr' ? 'text-error' : 'text-text-main'}>
                {chunk.text}
              </span>
            ))
          )
        ) : (
          <div className="h-full flex flex-col gap-2 whitespace-normal">
            <label htmlFor="stdin-input" className="text-text-faint text-2xs">
              Lines here are piped to the program's standard input on the next run.
            </label>
            <textarea
              id="stdin-input"
              value={stdinValue}
              onChange={(e) => onStdinChange?.(e.target.value)}
              placeholder={'42\nAlice'}
              className="flex-1 bg-bg-main border border-border rounded-[3px] p-2.5 text-text-main placeholder:text-text-faint focus:outline-none focus:border-accent resize-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}
