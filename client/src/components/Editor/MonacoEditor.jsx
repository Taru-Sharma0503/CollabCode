import React, { useRef, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { MonacoBinding } from 'y-monaco';

const COLLAB_COLORS = [
  '#6C8CFF', // Blue
  '#34D399', // Emerald
  '#FBBF24', // Amber
  '#F87171', // Rose
  '#A78BFA', // Purple
  '#F472B6', // Pink
  '#38BDF8', // Sky
  '#FB923C'  // Orange
];

export function getCollaboratorColor(userId = '') {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i);
    hash |= 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length];
}

// Collaborator names/avatars are user-controlled and are injected via innerHTML below,
// so they must be escaped to prevent script injection into other users' editors.
function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageUrl(url) {
  try {
    const parsed = new URL(url, window.location.origin);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : null;
  } catch (err) {
    return null;
  }
}

class RemoteCursorWidget {
  constructor(collaborator, color, monacoInstance) {
    this.collaborator = collaborator;
    this.color = color;
    this.monaco = monacoInstance;
    this.position = collaborator.cursor
      ? {
          lineNumber: collaborator.cursor.lineNumber,
          column: collaborator.cursor.column
        }
      : null;

    this.domNode = document.createElement('div');
    this.domNode.className = `remote-cursor-${collaborator.userId}`;
    this.domNode.style.pointerEvents = 'none';
    this.domNode.style.position = 'relative';
    this.domNode.style.zIndex = '50';

    this.update(collaborator);
  }

  update(collaborator) {
    this.collaborator = collaborator;
    this.position = collaborator.cursor
      ? {
          lineNumber: collaborator.cursor.lineNumber,
          column: collaborator.cursor.column
        }
      : null;

    const isTyping = Boolean(collaborator.cursor?.isTyping);
    const safeName = escapeHtml(collaborator.name || 'Collaborator');
    const initial = escapeHtml((collaborator.name || 'U').charAt(0).toUpperCase());
    const avatarUrl = collaborator.avatarUrl ? safeImageUrl(collaborator.avatarUrl) : null;

    const avatarHtml = avatarUrl
      ? `<img src="${escapeHtml(avatarUrl)}" alt="${safeName}" style="width: 15px; height: 15px; border-radius: 50%; object-fit: cover; flex-shrink: 0;" />`
      : `<div style="width: 15px; height: 15px; border-radius: 50%; background: rgba(255,255,255,0.3); display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: bold; flex-shrink: 0;">${initial}</div>`;

    const typingHtml = isTyping
      ? `<span style="display: inline-flex; align-items: center; gap: 2px; margin-left: 2px;">
           <span style="display: inline-block; width: 4px; height: 4px; border-radius: 50%; background: #ffffff; animation: pulse 0.8s infinite alternate;"></span>
           <span style="font-size: 9px; opacity: 0.95;">typing...</span>
         </span>`
      : '';

    this.domNode.innerHTML = `
      <div style="position: absolute; left: 0; top: 0; width: 2px; height: 18px; background-color: ${this.color}; box-shadow: 0 0 5px ${this.color}; pointer-events: none;"></div>
      <div style="position: absolute; left: 0; bottom: 100%; margin-bottom: 2px; display: inline-flex; align-items: center; gap: 4px; padding: 1.5px 6px; border-radius: 4px; background-color: ${this.color}; color: #ffffff; font-size: 10px; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; font-weight: 600; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.4); pointer-events: none; transition: all 0.15s ease;">
        ${avatarHtml}
        <span>${safeName}</span>
        ${typingHtml}
      </div>
    `;
  }

  getId() {
    return `remote-cursor-widget-${this.collaborator.userId}`;
  }

  getDomNode() {
    return this.domNode;
  }

  getPosition() {
    if (!this.position) return null;
    return {
      position: this.position,
      preference: [this.monaco.editor.ContentWidgetPositionPreference.EXACT]
    };
  }
}

export default function CollaborativeMonacoEditor({
  activeFile,
  ydoc,
  provider,
  collaborators = [],
  currentUserId = null,
  onCursorChange
}) {
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const bindingRef = useRef(null);
  const widgetsMapRef = useRef(new Map()); // userId -> RemoteCursorWidget
  const typingTimerRef = useRef(null);
  const syncedListenerRef = useRef(null);

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Define custom dark theme matching CollabCode design system
    monaco.editor.defineTheme('collabcode-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6272A4', fontStyle: 'italic' },
        { token: 'keyword', foreground: '6C8CFF' },
        { token: 'string', foreground: '34D399' },
        { token: 'number', foreground: 'FBBF24' }
      ],
      colors: {
        'editor.background': '#0B1220',
        'editor.foreground': '#F1F5F9',
        'editor.lineHighlightBackground': '#18243850',
        'editorCursor.foreground': '#6C8CFF',
        'editorWhitespace.foreground': '#26364D',
        'editorIndentGuide.background': '#182438',
        'editorIndentGuide.activeBackground': '#26364D'
      }
    });

    monaco.editor.setTheme('collabcode-dark');

    // Track cursor changes and typing events for presence broadcast
    editor.onDidChangeCursorPosition((e) => {
      if (onCursorChange) {
        onCursorChange({
          lineNumber: e.position.lineNumber,
          column: e.position.column,
          isTyping: false
        });
      }
    });

    editor.onDidChangeModelContent(() => {
      const pos = editor.getPosition();
      if (onCursorChange && pos) {
        onCursorChange({
          lineNumber: pos.lineNumber,
          column: pos.column,
          isTyping: true
        });

        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => {
          const currentPos = editor.getPosition();
          if (currentPos && onCursorChange) {
            onCursorChange({
              lineNumber: currentPos.lineNumber,
              column: currentPos.column,
              isTyping: false
            });
          }
        }, 1500);
      }
    });

    bindYjs(editor);
  };

  const bindYjs = (editor) => {
    if (!ydoc || !editor) return;

    if (bindingRef.current) {
      bindingRef.current.destroy();
      bindingRef.current = null;
    }

    if (syncedListenerRef.current) {
      syncedListenerRef.current.provider.off('synced', syncedListenerRef.current.handler);
      syncedListenerRef.current = null;
    }

    const doBind = () => {
      if (!editor || !ydoc) return;
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }

      try {
        const ytext = ydoc.getText('monaco');
        const model = editor.getModel();

        if (model && ytext) {
          bindingRef.current = new MonacoBinding(
            ytext,
            model,
            new Set([editor])
          );
        }
      } catch (err) {
        console.warn('[MonacoEditor] Failed to bind Yjs:', err);
      }
    };

    if (provider) {
      // Keep listening: the provider emits 'synced' again after reconnecting
      syncedListenerRef.current = { provider, handler: doBind };
      provider.on('synced', doBind);
    } else {
      doBind();
    }
  };

  // Re-bind Yjs when active file, ydoc or provider changes
  useEffect(() => {
    if (editorRef.current && ydoc) {
      bindYjs(editorRef.current);
    }

    return () => {
      if (syncedListenerRef.current) {
        syncedListenerRef.current.provider.off('synced', syncedListenerRef.current.handler);
        syncedListenerRef.current = null;
      }
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
      }
    };
  }, [activeFile?.id, ydoc, provider]);

  // Synchronize remote collaborator cursor widgets
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !activeFile) return;

    const widgetsMap = widgetsMapRef.current;
    const activeFileCollabs = (collaborators || []).filter(
      (c) =>
        c.userId !== currentUserId &&
        c.activeFileId === activeFile.id &&
        c.cursor &&
        c.cursor.lineNumber &&
        c.cursor.column &&
        c.status !== 'offline'
    );

    const activeCollabUserIds = new Set(activeFileCollabs.map((c) => c.userId));

    // Remove widgets for users no longer on this file or without cursor
    for (const [userId, widget] of widgetsMap.entries()) {
      if (!activeCollabUserIds.has(userId)) {
        try {
          editor.removeContentWidget(widget);
        } catch (err) {
          // ignore
        }
        widgetsMap.delete(userId);
      }
    }

    // Add or update widgets for active collaborators
    for (const collab of activeFileCollabs) {
      const color = getCollaboratorColor(collab.userId);
      if (widgetsMap.has(collab.userId)) {
        const widget = widgetsMap.get(collab.userId);
        widget.update(collab);
        try {
          editor.layoutContentWidget(widget);
        } catch (err) {
          // ignore
        }
      } else {
        const widget = new RemoteCursorWidget(collab, color, monaco);
        try {
          editor.addContentWidget(widget);
          widgetsMap.set(collab.userId, widget);
        } catch (err) {
          console.warn('[MonacoEditor] Failed to add cursor widget:', err);
        }
      }
    }
  }, [collaborators, activeFile?.id, currentUserId]);

  // Clean up all cursor widgets on unmount or file switch
  useEffect(() => {
    const editor = editorRef.current;
    const widgetsMap = widgetsMapRef.current;

    return () => {
      if (editor) {
        for (const widget of widgetsMap.values()) {
          try {
            editor.removeContentWidget(widget);
          } catch (err) {
            // ignore
          }
        }
      }
      widgetsMap.clear();
    };
  }, [activeFile?.id]);

  return (
    <div className="w-full h-full bg-bg-editor">
      <Editor
        key={activeFile ? activeFile.id : 'empty'}
        path={activeFile ? `file://${activeFile.id}/${activeFile.name}` : undefined}
        height="100%"
        language={activeFile?.language || 'javascript'}
        theme="vs-dark"
        options={{
          fontSize: 14,
          fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
          minimap: { enabled: true },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          automaticLayout: true,
          tabSize: 2,
          wordWrap: 'on'
        }}
        onMount={handleEditorDidMount}
      />
    </div>
  );
}
