import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import * as Y from 'yjs';
import {
  Users,
  MessageSquare,
  MessageCircle,
  Terminal,
  History,
  FileCode,
  Share2,
  ChevronLeft,
  ChevronRight,
  Save
} from 'lucide-react';
import { workspaceApi } from '../../services/workspaceApi';
import { fileApi } from '../../services/fileApi';
import { commentApi } from '../../services/commentApi';
import { executionApi } from '../../services/executionApi';
import { revisionApi } from '../../services/revisionApi';
import { getSocket } from '../../collaboration/socket';
import { SocketIOYjsProvider } from '../../collaboration/provider';
import { useAuth } from '../../context/AuthContext';
import { SOCKET_EVENTS } from '../../../../shared/contracts/socketEvents';

import Navbar from '../../components/layout/Navbar';
import FileExplorer from '../../components/FileExplorer/FileExplorer';
import CollaborativeMonacoEditor, { getCollaboratorColor } from '../../components/Editor/MonacoEditor';
import PresencePanel from '../../components/Presence/PresencePanel';
import ChatPanel from '../../components/Chat/ChatPanel';
import CommentsPanel from '../../components/Comments/CommentsPanel';
import ExecutionPanel from '../../components/ExecutionPanel/ExecutionPanel';
import Modal from '../../components/common/Modal';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';

const FINAL_EXECUTION_STATUSES = ['completed', 'failed', 'cancelled', 'timed_out'];

const getId = (item) => item?.id || item?._id;

// Returns the ids of `rootId` and all of its descendants in a flat file list
function collectDescendantIds(files, rootId) {
  const ids = new Set([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of files) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(getId(f))) {
        ids.add(getId(f));
        added = true;
      }
    }
  }
  return ids;
}

function addUniqueFile(prev, file) {
  const newId = getId(file);
  if (prev.some((f) => getId(f) === newId)) return prev;
  return [...prev, file];
}

export default function WorkspaceEditorPage() {
  const toast = useToast();
  const { workspaceId } = useParams();
  const { user } = useAuth();

  const [workspace, setWorkspace] = useState(null);
  const [files, setFiles] = useState([]);
  const [activeFile, setActiveFile] = useState(null);
  const [collaborators, setCollaborators] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [comments, setComments] = useState([]);

  // Panel state
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  const [rightTab, setRightTab] = useState('chat'); // 'chat', 'comments', 'presence', null
  const [bottomOpen, setBottomOpen] = useState(false);

  // Execution state
  const [execution, setExecution] = useState(null);
  const [outputChunks, setOutputChunks] = useState([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [stdinValue, setStdinValue] = useState('');
  // Id of the run started from this tab; executions of other collaborators in the
  // same workspace are broadcast to the room too and must not leak into our console.
  const executionIdRef = useRef(null);
  const pendingSubmitRef = useRef(false);

  // Snapshot modal
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [snapshotMessage, setSnapshotMessage] = useState('');
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);

  // Yjs provider state (docFileId = the file the current ydoc belongs to)
  const [ydoc, setYdoc] = useState(null);
  const [docFileId, setDocFileId] = useState(null);
  const [provider, setProvider] = useState(null);
  // 'connecting' until the server has sent the file's content, then 'synced'
  const [syncStatus, setSyncStatus] = useState('connecting');
  const providerRef = useRef(null);
  const socketRef = useRef(null);

  // Reload the file tree (e.g. after a revision restore replaced all files)
  const reloadFiles = useCallback(async () => {
    try {
      const filesData = await fileApi.list(workspaceId);
      const items = filesData.items || [];
      setFiles(items);
      setActiveFile((cur) => {
        if (!cur) return items.find((f) => f.type === 'file') || null;
        return items.find((f) => getId(f) === getId(cur)) || items.find((f) => f.type === 'file') || null;
      });
    } catch (err) {
      console.error('Failed to reload files:', err);
    }
  }, [workspaceId]);

  // 1. Initial Load: Workspace, Files, Chat, Comments
  useEffect(() => {
    let isMounted = true;

    async function loadWorkspaceData() {
      try {
        const [wsData, filesData, msgsData, commentsData] = await Promise.all([
          workspaceApi.getById(workspaceId),
          fileApi.list(workspaceId),
          workspaceApi.getMessages(workspaceId),
          commentApi.list(workspaceId)
        ]);

        if (!isMounted) return;

        setWorkspace(wsData.workspace);
        setFiles(filesData.items || []);
        setChatMessages(msgsData.items || []);
        setComments(commentsData.items || []);

        // Pick initial active file
        const firstFile = (filesData.items || []).find((f) => f.type === 'file');
        if (firstFile) {
          setActiveFile(firstFile);
        }
      } catch (err) {
        console.error('Failed to load workspace data:', err);
      }
    }

    loadWorkspaceData();
    return () => {
      isMounted = false;
    };
  }, [workspaceId]);

  // 2. Setup Socket.IO connection and workspace room
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    socketRef.current = socket;

    // Join workspace (and re-join after every reconnect: rooms are per connection)
    const joinWorkspace = () => {
      socket.emit(SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId }, (ack) => {
        if (ack?.ok && ack.presence) {
          setCollaborators(ack.presence);
        }
      });
    };
    joinWorkspace();
    socket.on('connect', joinWorkspace);

    // Listen to presence updates
    const onPresenceUpdated = (presence) => {
      setCollaborators((prev) => {
        const idx = prev.findIndex((p) => p.userId === presence.userId);
        if (presence.status === 'offline') {
          return prev.filter((p) => p.userId !== presence.userId);
        }
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = presence;
          return next;
        }
        return [...prev, presence];
      });
    };

    // Listen to file tree changes
    const onFileCreated = (newFile) => {
      setFiles((prev) => addUniqueFile(prev, newFile));
    };

    const onFileRenamed = (renamedFile) => {
      const renamedId = renamedFile.id || renamedFile._id;
      setFiles((prev) => prev.map((f) => ((f.id || f._id) === renamedId ? renamedFile : f)));
      setActiveFile((cur) => ((cur?.id || cur?._id) === renamedId ? renamedFile : cur));
    };

    const onFileDeleted = ({ fileId }) => {
      setFiles((prev) => {
        const removed = collectDescendantIds(prev, fileId);
        setActiveFile((cur) => (cur && removed.has(getId(cur)) ? null : cur));
        return prev.filter((f) => !removed.has(getId(f)));
      });
    };

    const onWorkspaceRestored = () => {
      reloadFiles();
    };

    // Listen to chat messages
    const onChatMessage = (msg) => {
      setChatMessages((prev) => [...prev, msg]);
    };

    // Listen to comment events
    const onCommentCreated = (comment) => {
      setComments((prev) => {
        const commentId = comment.id || comment._id;
        if (prev.some((c) => (c.id || c._id) === commentId)) return prev;
        return [comment, ...prev];
      });
    };

    const onCommentReplied = ({ commentId, reply }) => {
      setComments((prev) =>
        prev.map((c) => {
          if ((c.id || c._id) === commentId) {
            const replyId = reply.id || reply._id;
            const exists = (c.replies || []).some((r) => (r.id || r._id) === replyId);
            if (exists) return c;
            return { ...c, replies: [...(c.replies || []), reply] };
          }
          return c;
        })
      );
    };

    const onCommentResolved = ({ commentId, status }) => {
      setComments((prev) =>
        prev.map((c) => ((c.id || c._id) === commentId ? { ...c, status } : c))
      );
    };

    const onCommentDeleted = ({ commentId }) => {
      setComments((prev) => prev.filter((c) => (c.id || c._id) !== commentId));
    };

    // Listen to execution streaming
    const isOwnExecution = (executionId) => {
      if (executionIdRef.current) return executionIdRef.current === executionId;
      // Our submit request is still in flight: accept events, they can only be ours
      // or arrive before we know our id.
      return pendingSubmitRef.current;
    };

    const onExecOutput = (chunk) => {
      if (!isOwnExecution(chunk.executionId)) return;
      setOutputChunks((prev) => [...prev, { stream: chunk.stream, text: chunk.chunk }]);
    };

    const onExecStatus = (statusData) => {
      if (!isOwnExecution(statusData.executionId)) return;
      setExecution((prev) => ({ ...(prev || {}), ...statusData }));
      if (FINAL_EXECUTION_STATUSES.includes(statusData.status)) {
        setIsExecuting(false);
      }
    };

    socket.on(SOCKET_EVENTS.PRESENCE_UPDATED, onPresenceUpdated);
    socket.on(SOCKET_EVENTS.FILE_CREATED, onFileCreated);
    socket.on(SOCKET_EVENTS.FILE_RENAMED, onFileRenamed);
    socket.on(SOCKET_EVENTS.FILE_DELETED, onFileDeleted);
    socket.on(SOCKET_EVENTS.WORKSPACE_RESTORED, onWorkspaceRestored);
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, onChatMessage);
    socket.on(SOCKET_EVENTS.COMMENT_CREATED, onCommentCreated);
    socket.on(SOCKET_EVENTS.COMMENT_REPLIED, onCommentReplied);
    socket.on(SOCKET_EVENTS.COMMENT_RESOLVED, onCommentResolved);
    socket.on(SOCKET_EVENTS.COMMENT_DELETED, onCommentDeleted);
    socket.on(SOCKET_EVENTS.EXECUTION_OUTPUT, onExecOutput);
    socket.on(SOCKET_EVENTS.EXECUTION_STATUS, onExecStatus);

    return () => {
      socket.emit(SOCKET_EVENTS.WORKSPACE_LEAVE, { workspaceId });
      socket.off('connect', joinWorkspace);
      socket.off(SOCKET_EVENTS.WORKSPACE_RESTORED, onWorkspaceRestored);
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATED, onPresenceUpdated);
      socket.off(SOCKET_EVENTS.FILE_CREATED, onFileCreated);
      socket.off(SOCKET_EVENTS.FILE_RENAMED, onFileRenamed);
      socket.off(SOCKET_EVENTS.FILE_DELETED, onFileDeleted);
      socket.off(SOCKET_EVENTS.CHAT_MESSAGE, onChatMessage);
      socket.off(SOCKET_EVENTS.COMMENT_CREATED, onCommentCreated);
      socket.off(SOCKET_EVENTS.COMMENT_REPLIED, onCommentReplied);
      socket.off(SOCKET_EVENTS.COMMENT_RESOLVED, onCommentResolved);
      socket.off(SOCKET_EVENTS.COMMENT_DELETED, onCommentDeleted);
      socket.off(SOCKET_EVENTS.EXECUTION_OUTPUT, onExecOutput);
      socket.off(SOCKET_EVENTS.EXECUTION_STATUS, onExecStatus);
    };
  }, [workspaceId, reloadFiles]);

  // 3. Document provider binding when activeFile changes
  useEffect(() => {
    if (!activeFile || activeFile.type !== 'file') {
      setYdoc(null);
      setDocFileId(null);
      setProvider(null);
      return;
    }

    if (providerRef.current) {
      providerRef.current.destroy();
      providerRef.current = null;
    }

    const socket = getSocket();
    const doc = new Y.Doc();

    // Broadcast active file to presence
    if (socket && socket.connected) {
      socket.emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
        workspaceId,
        activeFileId: activeFile.id,
        status: 'active'
      });
    }

    // Connect Yjs provider
    const newProvider = new SocketIOYjsProvider({
      workspaceId,
      fileId: activeFile.id,
      ydoc: doc,
      socket
    });

    providerRef.current = newProvider;
    newProvider.on('status', setSyncStatus);
    setYdoc(doc);
    setDocFileId(activeFile.id);
    setProvider(newProvider);

    return () => {
      if (providerRef.current) {
        providerRef.current.destroy();
        providerRef.current = null;
      }
      setProvider(null);
      doc.destroy();
    };
  }, [activeFile?.id, workspaceId]);

  // File Operations Handlers
  const handleCreateFile = async (data) => {
    try {
      const res = await fileApi.create(workspaceId, data);
      setFiles((prev) => addUniqueFile(prev, res.file));
      if (res.file.type === 'file') {
        setActiveFile(res.file);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to create file');
    }
  };

  const handleRenameFile = async (fileId, newName) => {
    try {
      const res = await fileApi.update(workspaceId, fileId, { name: newName });
      setFiles((prev) => prev.map((f) => (f.id === fileId ? res.file : f)));
      setActiveFile((cur) => (cur?.id === fileId ? res.file : cur));
    } catch (err) {
      toast.error(err.message || 'Failed to rename file');
    }
  };

  const handleDeleteFile = async (fileId) => {
    try {
      await fileApi.delete(workspaceId, fileId);
      setFiles((prev) => {
        // Deleting a folder also deletes everything inside it
        const removed = collectDescendantIds(prev, fileId);
        setActiveFile((cur) => (cur && removed.has(getId(cur)) ? null : cur));
        return prev.filter((f) => !removed.has(getId(f)));
      });
    } catch (err) {
      toast.error(err.message || 'Failed to delete file');
    }
  };

  const handleDuplicateFile = async (fileId, copyName) => {
    try {
      const res = await fileApi.duplicate(workspaceId, fileId, { name: copyName });
      // The socket file:created event may already have added it
      setFiles((prev) => addUniqueFile(prev, res.file));
    } catch (err) {
      toast.error(err.message || 'Failed to duplicate file');
    }
  };

  // Chat message sending
  const handleSendMessage = (body) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit(SOCKET_EVENTS.CHAT_SEND, {
        workspaceId,
        clientMessageId: `msg_${Date.now()}`,
        body
      });
    }
  };

  // Comments handlers
  const handleCreateComment = async (data) => {
    try {
      const res = await commentApi.create(workspaceId, data);
      if (res?.comment) {
        setComments((prev) => {
          const commentId = res.comment.id || res.comment._id;
          if (prev.some((c) => (c.id || c._id) === commentId)) return prev;
          return [res.comment, ...prev];
        });
      }
    } catch (err) {
      toast.error(err.message || 'Failed to post comment');
    }
  };

  const handleReplyComment = async (commentId, body) => {
    try {
      const res = await commentApi.reply(workspaceId, commentId, { body });
      setComments((prev) =>
        prev.map((c) => {
          if ((c.id || c._id) === commentId) {
            const replyId = res.reply.id || res.reply._id;
            const exists = (c.replies || []).some((r) => (r.id || r._id) === replyId);
            if (exists) return c;
            return { ...c, replies: [...(c.replies || []), res.reply] };
          }
          return c;
        })
      );
    } catch (err) {
      toast.error(err.message || 'Failed to post reply');
    }
  };

  const handleResolveComment = async (commentId) => {
    try {
      await commentApi.resolve(workspaceId, commentId);
    } catch (err) {
      console.warn('Failed to resolve comment:', err);
    }
  };

  const handleReopenComment = async (commentId) => {
    try {
      await commentApi.reopen(workspaceId, commentId);
    } catch (err) {
      console.warn('Failed to reopen comment:', err);
    }
  };

  const handleDeleteComment = async (commentId) => {
    try {
      await commentApi.delete(workspaceId, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err) {
      toast.error(err.message || 'Failed to delete comment');
    }
  };

  // Execution runner
  const handleRunCode = async () => {
    if (!activeFile) return;

    setOutputChunks([]);
    setExecution(null);
    setBottomOpen(true);
    setIsExecuting(true);
    executionIdRef.current = null;
    pendingSubmitRef.current = true;

    try {
      const res = await executionApi.submit(workspaceId, {
        fileId: activeFile.id,
        language: activeFile.language || 'javascript',
        stdin: stdinValue
      });
      executionIdRef.current = res.execution.id;
      // Status events may have arrived before the HTTP response: keep the newest state
      setExecution((prev) => ({ ...res.execution, ...(prev || {}) }));
    } catch (err) {
      setOutputChunks([{ stream: 'stderr', text: err.message || 'Execution submission failed.' }]);
      setIsExecuting(false);
    } finally {
      pendingSubmitRef.current = false;
    }
  };

  const handleCancelExecution = async () => {
    if (!execution?.id) return;
    try {
      await executionApi.cancel(workspaceId, execution.id);
      setIsExecuting(false);
    } catch (err) {
      console.warn('Failed to cancel execution:', err);
    }
  };

  // Create Snapshot Revision
  const handleCreateSnapshot = async (e) => {
    e.preventDefault();
    if (!snapshotMessage.trim()) return;

    setCreatingSnapshot(true);
    try {
      const res = await revisionApi.create(workspaceId, { message: snapshotMessage.trim() });
      setSnapshotModalOpen(false);
      setSnapshotMessage('');
      const version = res?.revision?.version;
      toast.success(version ? `Snapshot saved as v${version}.` : 'Snapshot saved.');
    } catch (err) {
      toast.error(err.message || 'Failed to create revision snapshot.');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-bg-main text-text-main overflow-hidden">
      {/* Top Navbar */}
      <Navbar
        workspace={workspace}
        collaborators={collaborators}
        onRun={handleRunCode}
        isExecuting={isExecuting}
        isSynced={!activeFile || activeFile.type !== 'file' || syncStatus === 'synced'}
        syncLabel={syncStatus === 'offline' ? 'Offline' : syncStatus === 'error' ? 'Sync failed' : 'Loading file...'}
      />

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Collapsible File Explorer */}
        {leftSidebarOpen && (
          <div className="w-56 shrink-0 h-full">
            <FileExplorer
              files={files}
              activeFileId={activeFile?.id}
              onSelectFile={(f) => setActiveFile(f)}
              onCreateFile={handleCreateFile}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onDuplicateFile={handleDuplicateFile}
            />
          </div>
        )}

        {/* Center: Tabs + Monaco Editor + Bottom Execution Panel */}
        <div className="flex-1 flex flex-col min-w-0 h-full">
          {/* File Tabs Toolbar */}
          <div className="h-9 border-b border-border bg-bg-main flex items-center justify-between px-2 select-none">
            <div className="flex items-center space-x-1 overflow-x-auto">
              <button
                onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
                className="p-1 rounded text-text-muted hover:text-text-main hover:bg-border-hover/50 mr-1"
                title={leftSidebarOpen ? 'Hide Files' : 'Show Files'}
              >
                {leftSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>

              {activeFile ? (
                <div className="flex items-center space-x-2 bg-bg-editor border-t-2 border-accent px-3 py-1.5 text-xs font-medium text-text-main rounded-t">
                  <FileCode className="w-3.5 h-3.5 text-accent" />
                  <span>{activeFile.name}</span>
                </div>
              ) : (
                <span className="text-xs text-text-muted italic px-2">No file open</span>
              )}

              {/* Active file collaborators avatar list */}
              {activeFile && (
                <div className="flex items-center space-x-1 pl-2">
                  {collaborators
                    .filter(
                      (c) =>
                        c.userId !== user?.id &&
                        c.activeFileId === activeFile.id &&
                        c.status !== 'offline'
                    )
                    .map((c) => (
                      <div
                        key={c.userId}
                        title={`${c.name}${c.cursor?.isTyping ? ' (typing...)' : ''}`}
                        className="relative flex items-center justify-center w-5 h-5 rounded-full border text-[9px] font-bold overflow-hidden transition-transform hover:scale-110"
                        style={{ borderColor: getCollaboratorColor(c.userId) }}
                      >
                        {c.avatarUrl ? (
                          <img src={c.avatarUrl} alt={c.name} className="w-full h-full object-cover" />
                        ) : (
                          <span style={{ color: getCollaboratorColor(c.userId) }}>
                            {(c.name || 'U').charAt(0).toUpperCase()}
                          </span>
                        )}
                        {c.cursor?.isTyping && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse border border-bg-main" />
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="flex items-center space-x-2 text-xs">
              <button
                onClick={() => setBottomOpen((open) => !open)}
                className="flex items-center space-x-1 px-2.5 py-1 rounded bg-border text-text-main hover:bg-border-hover transition-colors font-medium"
                title={bottomOpen ? 'Hide console' : 'Show console (output & stdin)'}
              >
                <Terminal className="w-3.5 h-3.5 text-accent" />
                <span>Console</span>
              </button>
              <button
                onClick={() => setSnapshotModalOpen(true)}
                className="flex items-center space-x-1 px-2.5 py-1 rounded bg-border text-text-main hover:bg-border-hover transition-colors font-medium"
                title="Create revision snapshot"
              >
                <Save className="w-3.5 h-3.5 text-emerald-400" />
                <span>Save Revision</span>
              </button>
              <Link
                to={`/workspaces/${workspaceId}/history`}
                className="flex items-center space-x-1 px-2.5 py-1 rounded bg-border text-text-main hover:bg-border-hover transition-colors font-medium"
              >
                <History className="w-3.5 h-3.5 text-accent" />
                <span>History</span>
              </Link>
            </div>
          </div>

          {/* Monaco Editor Container */}
          <div className="flex-1 relative overflow-hidden bg-bg-editor">
            {activeFile && ydoc && docFileId === activeFile.id ? (
              <>
              {syncStatus !== 'synced' && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-bg-editor/80 text-xs text-text-muted pointer-events-none">
                  {syncStatus === 'offline'
                    ? 'Connection lost. Reconnecting...'
                    : syncStatus === 'error'
                      ? 'Could not load this file. Try reopening it.'
                      : 'Loading file...'}
                </div>
              )}
              <CollaborativeMonacoEditor
                activeFile={activeFile}
                ydoc={ydoc}
                provider={provider}
                collaborators={collaborators}
                currentUserId={user?.id}
                onCursorChange={(pos) => {
                  if (socketRef.current?.connected) {
                    socketRef.current.emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
                      workspaceId,
                      activeFileId: activeFile.id,
                      status: 'active',
                      cursor: pos
                    });
                  }
                }}
              />
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-text-muted text-sm">
                Select or create a file from the explorer to begin editing.
              </div>
            )}
          </div>

          {/* Bottom Execution Terminal */}
          {bottomOpen && (
            <ExecutionPanel
              execution={execution}
              outputChunks={outputChunks}
              isExecuting={isExecuting}
              stdinValue={stdinValue}
              onStdinChange={setStdinValue}
              onCancel={handleCancelExecution}
              onClear={() => setOutputChunks([])}
            />
          )}
        </div>

        {/* Right: Collapsible Tool Panels */}
        {rightTab && (
          <div className="w-80 shrink-0 h-full border-l border-border bg-bg-card flex flex-col">
            <div className="h-9 border-b border-border flex items-center justify-between px-2 bg-bg-main text-xs">
              <div className="flex items-center space-x-1">
                {[
                  { id: 'chat', label: 'Chat', icon: MessageSquare },
                  { id: 'comments', label: 'Comments', icon: MessageCircle },
                  { id: 'presence', label: 'Team', icon: Users }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setRightTab(tab.id)}
                    className={`flex items-center space-x-1 px-2.5 py-1 rounded text-xs transition-colors ${
                      rightTab === tab.id
                        ? 'bg-accent/20 text-accent font-semibold'
                        : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    <tab.icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>
              <button
                onClick={() => setRightTab(null)}
                className="text-text-muted hover:text-text-main p-1"
                title="Close panel"
              >
                &times;
              </button>
            </div>

            <div className="flex-1 overflow-hidden">
              {rightTab === 'chat' && (
                <ChatPanel
                  messages={chatMessages}
                  onSendMessage={handleSendMessage}
                  currentUser={user}
                />
              )}
              {rightTab === 'comments' && (
                <CommentsPanel
                  comments={comments}
                  files={files}
                  activeFile={activeFile}
                  onCreateComment={handleCreateComment}
                  onReplyComment={handleReplyComment}
                  onResolveComment={handleResolveComment}
                  onReopenComment={handleReopenComment}
                  onDeleteComment={handleDeleteComment}
                />
              )}
              {rightTab === 'presence' && (
                <PresencePanel
                  collaborators={collaborators}
                  activeFile={activeFile}
                />
              )}
            </div>
          </div>
        )}

        {/* Right Toggle Bar when panel is collapsed */}
        {!rightTab && (
          <div className="w-10 shrink-0 border-l border-border bg-bg-card flex flex-col items-center py-2 space-y-3">
            <button
              onClick={() => setRightTab('chat')}
              className="p-2 text-text-muted hover:text-accent rounded"
              title="Open Chat"
            >
              <MessageSquare className="w-4 h-4" />
            </button>
            <button
              onClick={() => setRightTab('comments')}
              className="p-2 text-text-muted hover:text-accent rounded"
              title="Open Comments"
            >
              <MessageCircle className="w-4 h-4" />
            </button>
            <button
              onClick={() => setRightTab('presence')}
              className="p-2 text-text-muted hover:text-accent rounded"
              title="Open Team"
            >
              <Users className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Snapshot Revision Modal */}
      <Modal
        isOpen={snapshotModalOpen}
        onClose={() => setSnapshotModalOpen(false)}
        title="Create Revision Snapshot"
      >
        <form onSubmit={handleCreateSnapshot} className="space-y-4">
          <Input
            label="Revision Message"
            value={snapshotMessage}
            onChange={(e) => setSnapshotMessage(e.target.value)}
            placeholder="e.g. Added auth middleware and tested endpoints"
            required
            autoFocus
          />
          <div className="flex justify-end space-x-2">
            <Button variant="secondary" onClick={() => setSnapshotModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={creatingSnapshot}>
              Create Snapshot
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
