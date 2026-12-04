import React, { useState } from 'react';
import { MessageCircle, CheckCircle, RotateCcw, Reply, Plus, Trash2, FileText, Layers } from 'lucide-react';
import Button from '../common/Button';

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

  return (
    <div className="h-full flex flex-col bg-bg-card border-l border-border text-text-main">
      {/* Top Header */}
      <div className="px-3 py-2 border-b border-border bg-bg-main space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold">
          <div className="flex items-center space-x-1.5 text-text-muted">
            <MessageCircle className="w-4 h-4 text-accent" />
            <span className="uppercase tracking-wider">Comments</span>
          </div>

          {/* Scope Selector: Current File vs All Files */}
          <div className="flex items-center bg-bg-card rounded p-0.5 border border-border">
            <button
              onClick={() => setScope('current')}
              className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                scope === 'current'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-text-main'
              }`}
              title="Show comments for the currently open file"
            >
              <FileText className="w-3 h-3" />
              <span>This File ({currentFileCount})</span>
            </button>
            <button
              onClick={() => setScope('all')}
              className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                scope === 'all'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-text-main'
              }`}
              title="Show comments across all workspace files"
            >
              <Layers className="w-3 h-3" />
              <span>All ({allCount})</span>
            </button>
          </div>
        </div>

        {/* Current File Subheader & Status Filters */}
        <div className="flex items-center justify-between text-[11px]">
          <div className="flex items-center space-x-1 text-text-muted truncate max-w-[150px]">
            {activeFile ? (
              <>
                <FileText className="w-3 h-3 text-accent shrink-0" />
                <span className="text-text-main font-medium truncate" title={activeFile.name}>
                  {activeFile.name}
                </span>
              </>
            ) : (
              <span className="italic text-text-muted">No file open</span>
            )}
          </div>

          <div className="flex items-center space-x-1">
            {['all', 'open', 'resolved'].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-1.5 py-0.5 rounded text-[10px] capitalize transition-colors ${
                  filter === f ? 'bg-border text-accent font-semibold' : 'text-text-muted hover:text-text-main'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Comments List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {scope === 'current' && !activeFile ? (
          <div className="text-center py-10 px-4 space-y-2">
            <FileText className="w-8 h-8 text-text-muted mx-auto opacity-40" />
            <p className="text-xs text-text-muted">
              Select or open a file from the explorer to view and add file-specific comments.
            </p>
          </div>
        ) : filteredComments.length === 0 ? (
          <div className="text-center py-10 px-4 space-y-2">
            <MessageCircle className="w-8 h-8 text-text-muted mx-auto opacity-40" />
            <p className="text-xs text-text-muted">
              {scope === 'current'
                ? `No ${filter !== 'all' ? filter : ''} comments on "${activeFile?.name}". Add the first one below!`
                : `No ${filter !== 'all' ? filter : ''} comments found in this workspace.`}
            </p>
          </div>
        ) : (
          filteredComments.map((c) => (
            <div
              key={c.id || c._id}
              className={`rounded-surface p-3 border text-xs space-y-2 transition-all ${
                c.status === 'resolved'
                  ? 'bg-bg-main/30 border-border/40 opacity-70'
                  : 'bg-bg-editor border-border'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-1.5">
                  <div className="w-5 h-5 rounded-full bg-accent/20 border border-border flex items-center justify-center text-[10px] font-bold text-accent overflow-hidden shrink-0">
                    {c.author?.avatarUrl ? (
                      <img src={c.author.avatarUrl} alt={c.author.name} className="w-full h-full object-cover" />
                    ) : (
                      (c.author?.name || 'U').charAt(0).toUpperCase()
                    )}
                  </div>
                  <span className="font-semibold text-text-main">{c.author?.name}</span>
                  <span className="text-[10px] text-text-muted">
                    {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div className="flex items-center space-x-1">
                  {c.status === 'open' ? (
                    <button
                      onClick={() => onResolveComment(c.id || c._id)}
                      title="Mark as resolved"
                      className="p-1 text-text-muted hover:text-success"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      onClick={() => onReopenComment(c.id || c._id)}
                      title="Reopen comment"
                      className="p-1 text-text-muted hover:text-warning"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => onDeleteComment(c.id || c._id)}
                    title="Delete comment"
                    className="p-1 text-text-muted hover:text-error"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* If viewing all files, show file badge */}
              {scope === 'all' && (
                <div className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-bg-card border border-border text-[10px] text-text-muted">
                  <FileText className="w-2.5 h-2.5 text-accent" />
                  <span>{getFileName(c.fileId)}</span>
                </div>
              )}

              <p className="text-text-main whitespace-pre-wrap">{c.body}</p>

              {/* Replies */}
              {c.replies?.length > 0 && (
                <div className="pl-3 border-l-2 border-border space-y-2 pt-1">
                  {c.replies.map((r, rIdx) => (
                    <div key={r.id || r._id || rIdx} className="space-y-0.5">
                      <div className="flex items-center space-x-1.5 text-[10px] text-text-muted">
                        <div className="w-4 h-4 rounded-full bg-border flex items-center justify-center text-[9px] font-bold text-text-muted overflow-hidden shrink-0">
                          {r.author?.avatarUrl ? (
                            <img src={r.author.avatarUrl} alt={r.author.name} className="w-full h-full object-cover" />
                          ) : (
                            (r.author?.name || 'U').charAt(0).toUpperCase()
                          )}
                        </div>
                        <span className="font-semibold text-text-main">{r.author?.name}</span>
                        <span>{new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <p className="text-text-main text-xs">{r.body}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Reply box */}
              {activeReplyId === (c.id || c._id) ? (
                <div className="pt-2 flex items-center space-x-1.5">
                  <input
                    type="text"
                    value={replyBodies[c.id || c._id] || ''}
                    onChange={(e) =>
                      setReplyBodies((prev) => ({ ...prev, [c.id || c._id]: e.target.value }))
                    }
                    placeholder="Write a reply..."
                    className="flex-1 rounded bg-bg-main border border-border px-2 py-1 text-xs text-text-main placeholder-text-muted focus:outline-none focus:border-accent"
                    autoFocus
                  />
                  <Button size="sm" onClick={() => handleReplySubmit(c.id || c._id)}>
                    Reply
                  </Button>
                  <button
                    onClick={() => setActiveReplyId(null)}
                    className="text-[10px] text-text-muted hover:text-text-main px-1"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setActiveReplyId(c.id || c._id)}
                  className="flex items-center space-x-1 text-[11px] text-accent hover:underline pt-1"
                >
                  <Reply className="w-3 h-3" />
                  <span>Reply</span>
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* New Comment Input Box for Active File */}
      <form onSubmit={handleCreate} className="p-3 border-t border-border bg-bg-card space-y-2">
        <textarea
          rows={2}
          value={newCommentBody}
          onChange={(e) => setNewCommentBody(e.target.value)}
          placeholder={
            activeFile
              ? `Add a comment on ${activeFile.name}...`
              : 'Select a file to comment...'
          }
          disabled={!activeFile}
          className="w-full rounded-surface bg-bg-editor border border-border p-2 text-xs text-text-main placeholder-text-muted focus:outline-none focus:border-accent resize-none disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          icon={Plus}
          disabled={!newCommentBody.trim() || !activeFile}
          className="w-full"
        >
          {activeFile ? `Comment on ${activeFile.name}` : 'Post Comment'}
        </Button>
      </form>
    </div>
  );
}
