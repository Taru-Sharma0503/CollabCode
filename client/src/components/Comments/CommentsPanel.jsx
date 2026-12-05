import React, { useState } from 'react';
import { CheckCircle, RotateCcw, Reply, Trash2, FileText } from 'lucide-react';
import Button from '../common/Button';
import Avatar from '../common/Avatar';

export default function CommentsPanel({
  comments = [],
  files = [],
  activeFile,
  onCreateComment,
  onReplyComment,
  onResolveComment,
  onReopenComment,
  onDeleteComment
}) {
  const [scope, setScope] = useState('current'); // 'current' | 'all'
  const [filter, setFilter] = useState('all'); // 'all' | 'open' | 'resolved'
  const [newCommentBody, setNewCommentBody] = useState('');
  const [replyBodies, setReplyBodies] = useState({});
  const [activeReplyId, setActiveReplyId] = useState(null);

  const activeFileId = activeFile ? String(activeFile.id || activeFile._id) : null;

  // Filter comments based on scope (current file vs all) and status
  const filteredComments = comments.filter((c) => {
    // Scope filter
    if (scope === 'current') {
      if (!activeFileId) return false;
      const commentFileId = String(c.fileId || c.file?._id || c.file);
      if (commentFileId !== activeFileId) return false;
    }

    // Status filter
    if (filter === 'open') return c.status === 'open';
    if (filter === 'resolved') return c.status === 'resolved';
    return true;
  });

  const getFileName = (fileId) => {
    if (!fileId) return 'Unknown file';
    const found = files.find((f) => String(f.id || f._id) === String(fileId));
    return found ? found.name : 'Unknown file';
  };

  const handleCreate = (e) => {
    e.preventDefault();
    if (!newCommentBody.trim() || !activeFile) return;

    onCreateComment({
      fileId: activeFile.id || activeFile._id,
      body: newCommentBody.trim(),
      anchor: { start: 0, end: 10 }
    });
    setNewCommentBody('');
  };

  const handleReplySubmit = (commentId) => {
    const text = replyBodies[commentId];
    if (!text || !text.trim()) return;

    onReplyComment(commentId, text.trim());
    setReplyBodies((prev) => ({ ...prev, [commentId]: '' }));
    setActiveReplyId(null);
  };

  // Count active file comments vs all comments
  const currentFileCount = activeFileId
    ? comments.filter((c) => String(c.fileId || c.file?._id || c.file) === activeFileId).length
    : 0;
  const allCount = comments.length;

  const segBtn = (active) =>
    `px-2 h-6 rounded-[2px] text-[11px] transition-colors ${
      active ? 'bg-bg-raised text-text-main' : 'text-text-muted hover:text-text-main'
    }`;

  return (
    <div className="h-full flex flex-col bg-bg-card text-text-main">
      {/* Scope + status filters */}
      <div className="px-3 py-2.5 border-b border-border space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 rounded-[3px] border border-border bg-bg-main" role="tablist" aria-label="Comment scope">
            <button
              role="tab"
              aria-selected={scope === 'current'}
              onClick={() => setScope('current')}
              className={segBtn(scope === 'current')}
              title="Show comments for the currently open file"
            >
              This file <span className="font-mono text-text-faint">{currentFileCount}</span>
            </button>
            <button
              role="tab"
              aria-selected={scope === 'all'}
              onClick={() => setScope('all')}
              className={segBtn(scope === 'all')}
              title="Show comments across all workspace files"
            >
              All <span className="font-mono text-text-faint">{allCount}</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5 text-[11px]">
            {['all', 'open', 'resolved'].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`capitalize transition-colors underline-offset-4 ${
                  filter === f ? 'text-text-main underline decoration-accent' : 'text-text-faint hover:text-text-main'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <p className="font-mono text-2xs text-text-faint truncate" title={activeFile?.name}>
          {activeFile ? (
            <>
              <FileText className="inline w-3 h-3 -mt-px mr-1" />
              {activeFile.name}
            </>
          ) : (
            'no file open'
          )}
        </p>
      </div>

      {/* Comments List */}
      <div className="flex-1 overflow-y-auto">
        {scope === 'current' && !activeFile ? (
          <p className="px-5 py-10 text-xs leading-5 text-text-muted">
            Open a file from the explorer to see its comments and add new ones.
          </p>
        ) : filteredComments.length === 0 ? (
          <p className="px-5 py-10 text-xs leading-5 text-text-muted">
            {scope === 'current'
              ? `No ${filter !== 'all' ? filter + ' ' : ''}comments on ${activeFile?.name} yet.`
              : `No ${filter !== 'all' ? filter + ' ' : ''}comments in this workspace.`}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {filteredComments.map((c) => {
              const cid = c.id || c._id;
              const resolved = c.status === 'resolved';
              return (
                <li key={cid} className={`group px-3 py-3 text-xs space-y-2 ${resolved ? 'opacity-60' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar id={c.author?.id || c.author?._id} name={c.author?.name} src={c.author?.avatarUrl} size="xs" />
                      <span className="font-medium text-text-main truncate">{c.author?.name}</span>
                      <span className="font-mono text-2xs text-text-faint shrink-0">
                        {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {resolved && <span className="tag">resolved</span>}
                    </div>
                    <div className="flex items-center opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      {c.status === 'open' ? (
                        <button
                          onClick={() => onResolveComment(cid)}
                          title="Mark as resolved"
                          aria-label="Mark as resolved"
                          className="p-1 rounded-[3px] text-text-muted hover:text-success hover:bg-bg-raised"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          onClick={() => onReopenComment(cid)}
                          title="Reopen comment"
                          aria-label="Reopen comment"
                          className="p-1 rounded-[3px] text-text-muted hover:text-warning hover:bg-bg-raised"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => onDeleteComment(cid)}
                        title="Delete comment"
                        aria-label="Delete comment"
                        className="p-1 rounded-[3px] text-text-muted hover:text-error hover:bg-bg-raised"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {scope === 'all' && (
                    <p className="font-mono text-2xs text-text-faint">in {getFileName(c.fileId)}</p>
                  )}

                  <p className="text-[13px] leading-5 text-text-main whitespace-pre-wrap pl-7">{c.body}</p>

                  {c.replies?.length > 0 && (
                    <div className="ml-7 pl-3 border-l border-border-strong space-y-2.5 pt-0.5">
                      {c.replies.map((r, rIdx) => (
                        <div key={r.id || r._id || rIdx} className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-2xs text-text-faint">
                            <span className="font-medium text-text-main text-xs">{r.author?.name}</span>
                            <span className="font-mono">
                              {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="text-text-main text-[13px] leading-5">{r.body}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pl-7">
                    {activeReplyId === cid ? (
                      <div className="pt-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={replyBodies[cid] || ''}
                          onChange={(e) => setReplyBodies((prev) => ({ ...prev, [cid]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleReplySubmit(cid);
                            if (e.key === 'Escape') setActiveReplyId(null);
                          }}
                          placeholder="Reply…"
                          aria-label="Reply"
                          className="flex-1 min-w-0 h-7 rounded-[3px] bg-bg-editor border border-border px-2 text-xs text-text-main placeholder:text-text-faint focus:outline-none focus:border-accent"
                          autoFocus
                        />
                        <Button size="sm" onClick={() => handleReplySubmit(cid)}>
                          Reply
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setActiveReplyId(null)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setActiveReplyId(cid)}
                        className="inline-flex items-center gap-1 text-[11px] text-text-faint hover:text-text-main transition-colors"
                      >
                        <Reply className="w-3 h-3" />
                        Reply
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* New comment on the active file */}
      <form onSubmit={handleCreate} className="p-3 border-t border-border space-y-2">
        <textarea
          rows={2}
          value={newCommentBody}
          onChange={(e) => setNewCommentBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleCreate(e);
          }}
          placeholder={activeFile ? `Comment on ${activeFile.name}…` : 'Open a file to comment'}
          aria-label="New comment"
          disabled={!activeFile}
          className="w-full rounded-[3px] bg-bg-editor border border-border px-2.5 py-2 text-[13px] text-text-main placeholder:text-text-faint focus:outline-none focus:border-accent resize-none disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <div className="flex items-center justify-between">
          <span className="font-mono text-2xs text-text-faint">ctrl + enter</span>
          <Button type="submit" size="sm" variant="primary" disabled={!newCommentBody.trim() || !activeFile}>
            Comment
          </Button>
        </div>
      </form>
    </div>
  );
}
