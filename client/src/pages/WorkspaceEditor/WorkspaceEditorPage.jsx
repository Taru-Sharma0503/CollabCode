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
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  Save
} from 'lucide-react';
import { workspaceApi } from '../../services/workspaceApi';
import { fileApi } from '../../services/fileApi';
import { commentApi } from '../../services/commentApi';
import { executionApi } from '../../services/executionApi';
import { runInBrowser, cancelBrowserRun, preloadBrowserRunner } from '../../services/browserRunner';
import { isHtmlFile, buildPathIndex, referencedPaths, buildPreviewDocument } from '../../services/webPreview';
import { revisionApi } from '../../services/revisionApi';
import { getSocket } from '../../collaboration/socket';
import { SocketIOYjsProvider } from '../../collaboration/provider';
import { useAuth } from '../../context/AuthContext';
import { SOCKET_EVENTS } from '../../../../shared/contracts/socketEvents';

import Navbar from '../../components/layout/Navbar';
import FileExplorer from '../../components/FileExplorer/FileExplorer';
import CollaborativeMonacoEditor from '../../components/Editor/MonacoEditor';
import Avatar from '../../components/common/Avatar';
import PresencePanel from '../../components/Presence/PresencePanel';
import ChatPanel from '../../components/Chat/ChatPanel';
import CommentsPanel from '../../components/Comments/CommentsPanel';
import ExecutionPanel from '../../components/ExecutionPanel/ExecutionPanel';
import Modal from '../../components/common/Modal';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';

const FINAL_EXECUTION_STATUSES = ['completed', 'failed', 'cancelled', 'timed_out'];
// "browser" (default): code runs in a sandboxed iframe in the user's own browser, so the backend
// needs no Docker (works on Render). "server": the backend's Docker sandbox runs it.
const EXECUTION_MODE = import.meta.env.VITE_EXECUTION_MODE === 'server' ? 'server' : 'browser';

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
  // Panels start open on wide screens; on phones/tablets they open as overlays on demand
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768);
  const [rightTab, setRightTab] = useState(() =>
    typeof window === 'undefined' || window.innerWidth >= 1200 ? 'chat' : null
  ); // 'chat', 'comments', 'presence', null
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
  const browserRunIdRef = useRef(null);
  const [preview, setPreview] = useState(null); // { document, title, key } for HTML/CSS/JS pages
  const previewCounterRef = useRef(0);

  // Current text of a file: the live editor document for the open file, the server copy otherwise.
  const getFileContent = useCallback(
    async (file) => {
      const id = file.id || file._id;
      if (ydoc && docFileId === id && activeFile?.id === id) return ydoc.getText('monaco').toString();
      const res = await fileApi.getById(workspaceId, id);
      return res.file?.content ?? res.content ?? '';
    },
    [ydoc, docFileId, activeFile?.id, workspaceId]
  );

  /**
   * The HTML page that Run should preview for the active file, or null to run the file as a
   * program: the file itself if it's HTML; for CSS/JS, the HTML file that links it.
   */
  const findPreviewPage = async (file) => {
    if (isHtmlFile(file)) return file;
    const lang = (file.language || '').toLowerCase();
    if (lang !== 'css' && lang !== 'javascript') return null;

    const htmlFiles = files.filter(isHtmlFile);
    if (htmlFiles.length === 0) return null;
    const { pathOf } = buildPathIndex(files);
    const targetPath = pathOf(file);
    for (const html of htmlFiles) {
      const content = await getFileContent(html);
      if (referencedPaths(pathOf(html), content).includes(targetPath)) return html;
    }
    // A stylesheet only makes sense inside a page: fall back to index.html.
    if (lang === 'css') return htmlFiles.find((f) => /^index\.html?$/i.test(f.name)) || htmlFiles[0];
    return null;
  };

  const showPreview = async (htmlFile) => {
    setOutputChunks([]);
    setBottomOpen(true);
    try {
      const { document: doc, warnings } = await buildPreviewDocument({ htmlFile, files, getContent: getFileContent });
      setOutputChunks(warnings.map((w) => ({ stream: 'stderr', text: `${w}
` })));
      previewCounterRef.current += 1;
      setPreview({ document: doc, title: htmlFile.name, key: previewCounterRef.current });
      setExecution({ status: 'preview', language: 'html' });
    } catch (err) {
      setOutputChunks([{ stream: 'stderr', text: `Could not build the preview: ${err.message}
` }]);
    }
  };

  const handlePreviewOutput = useCallback((stream, text) => {
    setOutputChunks((prev) => [...prev, { stream, text }]);
  }, []);

  useEffect(() => {
    if (EXECUTION_MODE === 'browser') preloadBrowserRunner();
  }, []);

  const runCodeInBrowser = async () => {
    if (!ydoc || docFileId !== activeFile.id || syncStatus !== 'synced') {
      toast.error('The file is still loading. Try again in a moment.');
      return;
    }

    // What collaborators currently see in the editor, including unsaved live edits.
    const code = ydoc.getText('monaco').toString();
    const language = (activeFile.language || 'javascript').toLowerCase();

    setOutputChunks([]);
    setExecution({ status: 'running', language });
    setBottomOpen(true);
    setIsExecuting(true);
    browserRunIdRef.current = null;

    try {
      const { runId, done } = await runInBrowser({
        language,
        code,
        stdin: stdinValue,
        onOutput: (stream, text) => {
          if (browserRunIdRef.current !== null && browserRunIdRef.current !== runId) return;
          setOutputChunks((prev) => [...prev, { stream, text }]);
        },
        onStatus: (status) => {
          if (browserRunIdRef.current !== null && browserRunIdRef.current !== runId) return;
          setExecution((prev) => ({ ...(prev || {}), status }));
        }
      });
      browserRunIdRef.current = runId;
      setExecution((prev) => ({ ...(prev || {}), id: runId }));

      const result = await done;
      if (browserRunIdRef.current !== runId) return; // a newer run replaced this one
      setExecution((prev) => ({ ...(prev || {}), ...result }));
      setIsExecuting(false);
    } catch (err) {
      setOutputChunks([{ stream: 'stderr', text: err.message || 'Could not run the code.' }]);
      setExecution(null);
      setIsExecuting(false);
    }
  };

  const handleRunCode = async () => {
    if (!activeFile) return;

    // HTML/CSS/JS pages: render a live preview instead of running a file as a program.
    if (activeFile.type === 'file') {
      try {
        const page = await findPreviewPage(activeFile);
        if (page) {
          await showPreview(page);
          return;
        }
      } catch (err) {
        toast.error(err.message || 'Could not load the page files.');
        return;
      }
    }
    setPreview(null);

    if (EXECUTION_MODE === 'browser') {
      await runCodeInBrowser();
      return;
    }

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
    if (EXECUTION_MODE === 'browser') {
      if (browserRunIdRef.current) cancelBrowserRun(browserRunIdRef.current);
      return;
    }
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

  const RIGHT_TABS = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'comments', label: 'Comments', icon: MessageCircle },
    { id: 'presence', label: 'People', icon: Users }
  ];

  const viewersOnFile = activeFile
    ? collaborators.filter(
        (c) => c.userId !== user?.id && c.activeFileId === activeFile.id && c.status !== 'offline'
      )
    : [];

  return (
    <div className="h-screen w-screen flex flex-col bg-bg-main text-text-main overflow-hidden">
      <Navbar
        workspace={workspace}
        collaborators={collaborators}
        onRun={handleRunCode}
        isExecuting={isExecuting}
        isSynced={!activeFile || activeFile.type !== 'file' || syncStatus === 'synced'}
        syncLabel={syncStatus === 'offline' ? 'Offline' : syncStatus === 'error' ? 'Sync failed' : 'Loading file...'}
      />

      <div className="relative flex-1 flex overflow-hidden">
        {/* Left: file explorer (overlay below md) */}
        {leftSidebarOpen && (
          <>
            <div className="md:hidden absolute inset-0 z-20 bg-scrim" onClick={() => setLeftSidebarOpen(false)} aria-hidden="true" />
            <div className="absolute md:static inset-y-0 left-0 z-30 w-64 md:w-56 shrink-0 h-full">
              <FileExplorer
                files={files}
                activeFileId={activeFile?.id}
                onSelectFile={(f) => {
                  setActiveFile(f);
                  if (window.innerWidth < 768) setLeftSidebarOpen(false);
                }}
                onCreateFile={handleCreateFile}
                onRenameFile={handleRenameFile}
                onDeleteFile={handleDeleteFile}
                onDuplicateFile={handleDuplicateFile}
              />
            </div>
          </>
        )}

        {/* Center: tab strip, editor, console */}
        <div className="flex-1 flex flex-col min-w-0 h-full">
          <div className="h-9 shrink-0 border-b border-border bg-bg-main flex items-stretch justify-between pr-2 select-none">
            <div className="flex items-stretch min-w-0">
              <button
                onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
                className="w-9 shrink-0 flex items-center justify-center border-r border-border text-text-faint hover:text-text-main hover:bg-bg-raised transition-colors"
                title={leftSidebarOpen ? 'Hide files' : 'Show files'}
                aria-label={leftSidebarOpen ? 'Hide files' : 'Show files'}
                aria-pressed={leftSidebarOpen}
              >
                {leftSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
              </button>

              {activeFile ? (
                <div className="relative -mb-px flex items-center gap-2 min-w-0 px-3 bg-bg-editor border-r border-border font-mono text-xs text-text-main before:absolute before:top-0 before:inset-x-0 before:h-[2px] before:bg-accent">
                  <FileCode className="w-3.5 h-3.5 shrink-0 text-text-muted" strokeWidth={1.75} />
                  <span className="truncate">{activeFile.name}</span>
                </div>
              ) : (
                <span className="flex items-center px-3 font-mono text-xs text-text-faint">no file open</span>
              )}

              {viewersOnFile.length > 0 && (
                <div className="hidden sm:flex items-center gap-1 pl-3" aria-label="Also viewing this file">
                  {viewersOnFile.map((c) => (
                    <span key={c.userId} className="relative">
                      <Avatar
                        id={c.userId}
                        name={c.name}
                        src={c.avatarUrl}
                        size="xs"
                        title={`${c.name}${c.cursor?.isTyping ? ' (typing…)' : ''}`}
                      />
                      {c.cursor?.isTyping && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-success ring-1 ring-bg-main" />
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                onClick={() => setBottomOpen((open) => !open)}
                className="tool-btn"
                aria-pressed={bottomOpen}
                title={bottomOpen ? 'Hide console' : 'Show console (output & stdin)'}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Console</span>
              </button>
              <button onClick={() => setSnapshotModalOpen(true)} className="tool-btn" title="Save a named revision snapshot">
                <Save className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Save revision</span>
              </button>
              <Link to={`/workspaces/${workspaceId}/history`} className="tool-btn" title="Revision history">
                <History className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">History</span>
              </Link>
            </div>
          </div>

          <div className="flex-1 relative overflow-hidden bg-bg-editor">
            {activeFile && ydoc && docFileId === activeFile.id ? (
              <>
                {syncStatus !== 'synced' && (
                  <div className="absolute inset-x-0 top-0 z-10 flex justify-center pointer-events-none">
                    <span
                      className={`mt-3 inline-flex items-center gap-2 px-3 h-7 rounded-[3px] border font-mono text-2xs bg-bg-card ${
                        syncStatus === 'error' ? 'border-error/50 text-error' : 'border-border-strong text-text-muted'
                      }`}
                      role="status"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${syncStatus === 'error' ? 'bg-error' : 'bg-warning animate-caret'}`} />
                      {syncStatus === 'offline'
                        ? 'connection lost — reconnecting'
                        : syncStatus === 'error'
                          ? 'could not load this file — try reopening it'
                          : 'loading file'}
                    </span>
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
              <div className="h-full flex items-center justify-center p-6">
                <div className="max-w-xs font-mono text-xs leading-6 text-text-faint">
                  <p className="text-text-muted">No file open.</p>
                  <p>
                    Pick one from the{' '}
                    <button onClick={() => setLeftSidebarOpen(true)} className="text-text-main underline underline-offset-4 decoration-border-strong hover:decoration-accent">
                      explorer
                    </button>
                    , or create a new file there.
                  </p>
                </div>
              </div>
            )}
          </div>

          {bottomOpen && (
            <ExecutionPanel
              execution={execution}
              outputChunks={outputChunks}
              isExecuting={isExecuting}
              stdinValue={stdinValue}
              onStdinChange={setStdinValue}
              onCancel={handleCancelExecution}
              onClear={() => setOutputChunks([])}
              preview={preview}
              onPreviewOutput={handlePreviewOutput}
            />
          )}
        </div>

        {/* Right: chat / comments / people (overlay below xl) */}
        {rightTab && (
          <>
            <div className="xl:hidden absolute inset-0 z-20 bg-scrim" onClick={() => setRightTab(null)} aria-hidden="true" />
            <div className="absolute xl:static inset-y-0 right-0 z-30 w-full max-w-[22rem] xl:w-80 shrink-0 h-full border-l border-border bg-bg-card flex flex-col">
              <div className="h-9 shrink-0 border-b border-border flex items-stretch justify-between pl-3 pr-1 bg-bg-main">
                <div className="flex items-stretch gap-4" role="tablist" aria-label="Side panel">
                  {RIGHT_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={rightTab === tab.id}
                      onClick={() => setRightTab(tab.id)}
                      className={`relative text-xs transition-colors ${
                        rightTab === tab.id
                          ? 'text-text-main after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent'
                          : 'text-text-faint hover:text-text-main'
                      }`}
                    >
                      {tab.label}
                      {tab.id === 'presence' && collaborators.length > 0 && (
                        <span className="ml-1 font-mono text-2xs text-text-faint">{collaborators.length}</span>
                      )}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setRightTab(null)}
                  className="my-auto p-1.5 rounded-[3px] text-text-faint hover:text-text-main hover:bg-bg-raised"
                  title="Close panel"
                  aria-label="Close panel"
                >
                  <PanelRightClose className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-hidden">
                {rightTab === 'chat' && (
                  <ChatPanel messages={chatMessages} onSendMessage={handleSendMessage} currentUser={user} />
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
                {rightTab === 'presence' && <PresencePanel collaborators={collaborators} activeFile={activeFile} />}
              </div>
            </div>
          </>
        )}

        {/* Collapsed rail */}
        {!rightTab && (
          <div className="w-10 shrink-0 border-l border-border bg-bg-main flex flex-col items-center py-1.5 gap-0.5">
            {RIGHT_TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setRightTab(tab.id)}
                className="w-8 h-8 flex items-center justify-center rounded-[3px] text-text-faint hover:text-text-main hover:bg-bg-raised transition-colors"
                title={`Open ${tab.label}`}
                aria-label={`Open ${tab.label}`}
              >
                <tab.icon className="w-4 h-4" strokeWidth={1.75} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Snapshot Revision Modal */}
      <Modal
        isOpen={snapshotModalOpen}
        onClose={() => setSnapshotModalOpen(false)}
        title="Save a revision"
      >
        <form onSubmit={handleCreateSnapshot} className="space-y-4">
          <Input
            label="What changed?"
            value={snapshotMessage}
            onChange={(e) => setSnapshotMessage(e.target.value)}
            placeholder="e.g. Added auth middleware and tested endpoints"
            required
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSnapshotModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={creatingSnapshot}>
              Save revision
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
