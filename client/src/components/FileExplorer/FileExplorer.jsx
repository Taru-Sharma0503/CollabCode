import React, { useState, useMemo } from 'react';
import {
  Folder,
  FolderOpen,
  FileCode,
  FileText,
  FilePlus,
  FolderPlus,
  Trash2,
  Copy,
  Edit2,
  ChevronRight,
  ChevronDown
} from 'lucide-react';

// "index.js" -> "index-copy.js" (keeps the extension so syntax highlighting still works)
function makeCopyName(fileName) {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? `${fileName.slice(0, dot)}-copy${fileName.slice(dot)}` : `${fileName}-copy`;
}
import Modal from '../common/Modal';
import Input from '../common/Input';
import Button from '../common/Button';

export default function FileExplorer({
  files = [],
  activeFileId = null,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onDuplicateFile
}) {
  const [openFolders, setOpenFolders] = useState(new Set());
  const [modalType, setModalType] = useState(null); // 'create_file', 'create_folder', 'rename', 'delete'
  const [targetItem, setTargetItem] = useState(null);
  const [itemName, setItemName] = useState('');
  const [contextMenuId, setContextMenuId] = useState(null);

  const toggleFolder = (folderId) => {
    setOpenFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const EXT_COLORS = {
    js: 'var(--syn-keyword)', jsx: 'var(--syn-keyword)', mjs: 'var(--syn-keyword)', cjs: 'var(--syn-keyword)',
    ts: 'var(--syn-type)', tsx: 'var(--syn-type)',
    html: 'var(--syn-number)', css: 'var(--syn-css)', json: 'var(--syn-string)',
    py: 'var(--syn-type)', md: 'rgb(var(--c-text-muted))'
  };

  const getFileIcon = (fileName, isFolder, isOpen) => {
    if (isFolder) {
      return isOpen
        ? <FolderOpen className="w-3.5 h-3.5 shrink-0 text-text-muted" strokeWidth={1.75} />
        : <Folder className="w-3.5 h-3.5 shrink-0 text-text-muted" strokeWidth={1.75} />;
    }
    const ext = fileName.split('.').pop()?.toLowerCase();
    const color = EXT_COLORS[ext];
    if (color) {
      return <FileCode className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} style={{ color }} />;
    }
    return <FileText className="w-3.5 h-3.5 shrink-0 text-text-faint" strokeWidth={1.75} />;
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    if (!itemName.trim()) return;

    if (modalType === 'create_file' || modalType === 'create_folder') {
      onCreateFile({
        name: itemName.trim(),
        type: modalType === 'create_file' ? 'file' : 'folder',
        parentId: targetItem ? targetItem.id : null
      });
      // Expand the folder the new item was created in so it is visible
      if (targetItem) {
        setOpenFolders((prev) => new Set(prev).add(targetItem.id));
      }
    } else if (modalType === 'rename') {
      onRenameFile(targetItem.id, itemName.trim());
    }

    setModalType(null);
    setItemName('');
    setTargetItem(null);
  };

  const uniqueFiles = useMemo(() => {
    const seen = new Set();
    return files.filter((f) => {
      const id = f.id || f._id;
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [files]);

  const renderTree = (parentId = null, depth = 0) => {
    const items = uniqueFiles.filter((f) => (f.parentId || null) === parentId);

    // Folders first, then files sorted alphabetically
    items.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return items.map((item) => {
      const isFolder = item.type === 'folder';
      const isOpen = openFolders.has(item.id);
      const isActive = item.id === activeFileId;

      return (
        <div key={item.id} className="select-none">
          <div
            onClick={() => {
              if (isFolder) toggleFolder(item.id);
              else onSelectFile(item);
            }}
            role="treeitem"
            aria-selected={isActive}
            aria-expanded={isFolder ? isOpen : undefined}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (isFolder) toggleFolder(item.id);
                else onSelectFile(item);
              }
            }}
            className={`group relative flex items-center justify-between h-[26px] pr-1 font-mono text-[12px] cursor-pointer focus:outline-none focus-visible:bg-bg-raised ${
              isActive
                ? 'bg-bg-raised text-text-main before:absolute before:left-0 before:inset-y-0 before:w-[2px] before:bg-accent'
                : 'text-text-muted hover:text-text-main hover:bg-bg-raised/60'
            }`}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
          >
            <div className="flex items-center gap-1.5 truncate">
              {isFolder ? (
                isOpen ? <ChevronDown className="w-3 h-3 shrink-0 text-text-faint" /> : <ChevronRight className="w-3 h-3 shrink-0 text-text-faint" />
              ) : (
                <span className="w-3 shrink-0" />
              )}
              {getFileIcon(item.name, isFolder, isOpen)}
              <span className="truncate">{item.name}</span>
            </div>

            <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center bg-inherit">
              {isFolder && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setTargetItem(item);
                      setItemName('');
                      setModalType('create_file');
                    }}
                    title="New file in folder"
                    className="p-1 rounded-[2px] text-text-faint hover:text-text-main hover:bg-bg-main"
                  >
                    <FilePlus className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setTargetItem(item);
                      setItemName('');
                      setModalType('create_folder');
                    }}
                    title="New folder in folder"
                    className="p-1 rounded-[2px] text-text-faint hover:text-text-main hover:bg-bg-main"
                  >
                    <FolderPlus className="w-3 h-3" />
                  </button>
                </>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setTargetItem(item);
                  setItemName(item.name);
                  setModalType('rename');
                }}
                title="Rename"
                className="p-1 rounded-[2px] text-text-faint hover:text-text-main hover:bg-bg-main"
              >
                <Edit2 className="w-3 h-3" />
              </button>
              {!isFolder && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDuplicateFile(item.id, makeCopyName(item.name));
                  }}
                  title="Duplicate"
                  className="p-1 rounded-[2px] text-text-faint hover:text-text-main hover:bg-bg-main"
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`Delete ${item.name}?`)) {
                    onDeleteFile(item.id);
                  }
                }}
                title="Delete"
                className="p-1 rounded-[2px] text-text-faint hover:text-error hover:bg-bg-main"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {isFolder && isOpen && renderTree(item.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="h-full flex flex-col bg-bg-card border-r border-border text-text-main">
      <div className="flex items-center justify-between h-9 pl-3 pr-1.5 border-b border-border">
        <span className="label-mono">Explorer</span>
        <div className="flex items-center">
          <button
            onClick={() => {
              setTargetItem(null);
              setItemName('');
              setModalType('create_file');
            }}
            title="New File"
            className="p-1.5 rounded-[3px] text-text-faint hover:bg-bg-raised hover:text-text-main transition-colors"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setTargetItem(null);
              setItemName('');
              setModalType('create_folder');
            }}
            title="New Folder"
            className="p-1.5 rounded-[3px] text-text-faint hover:bg-bg-raised hover:text-text-main transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1.5" role="tree" aria-label="Files">
        {files.length === 0 ? (
          <div className="px-4 py-6 text-xs leading-5 text-text-muted">
            This workspace is empty. Use the new-file button above to add the first file.
          </div>
        ) : (
          renderTree(null, 0)
        )}
      </div>

      <Modal
        isOpen={!!modalType}
        onClose={() => setModalType(null)}
        title={
          modalType === 'create_file' ? (targetItem ? `New File in ${targetItem.name}` : 'Create New File') :
          modalType === 'create_folder' ? (targetItem ? `New Folder in ${targetItem.name}` : 'Create New Folder') :
          modalType === 'rename' ? 'Rename Item' : 'Action'
        }
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Input
            label="Name"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder={modalType === 'create_folder' ? 'components' : 'App.js'}
            required
            autoFocus
          />
          <div className="flex justify-end space-x-2">
            <Button variant="secondary" onClick={() => setModalType(null)}>Cancel</Button>
            <Button type="submit" variant="primary">{modalType === 'rename' ? 'Rename' : 'Create'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
