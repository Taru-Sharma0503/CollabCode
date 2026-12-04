const Y = require('yjs');
const documentPersistence = require('./documentPersistence');

class DocumentManager {
  constructor() {
    // key: `${workspaceId}:${fileId}` -> { ydoc, workspaceId, fileId, saveTimeout, lastSaved, dirty }
    this.docs = new Map();
    // key -> Promise<docEntry> for documents currently being loaded from the database.
    // Prevents two concurrent joins from creating two diverging Y.Doc instances.
    this.loading = new Map();
  }

  getKey(workspaceId, fileId) {
    return `${workspaceId}:${fileId}`;
  }

  async getOrCreateEntry(workspaceId, fileId) {
    const key = this.getKey(workspaceId, fileId);

    if (this.docs.has(key)) {
      return this.docs.get(key);
    }

    if (this.loading.has(key)) {
      return this.loading.get(key);
    }

    const loadPromise = (async () => {
      const ydoc = new Y.Doc();
      await documentPersistence.loadDocumentState(workspaceId, fileId, ydoc);

      const docEntry = {
        ydoc,
        workspaceId: String(workspaceId),
        fileId: String(fileId),
        saveTimeout: null,
        lastSaved: Date.now(),
        dirty: false
      };

      // Attach listener to trigger debounced auto-persistence on changes
      ydoc.on('update', () => {
        docEntry.dirty = true;
        this.scheduleSave(workspaceId, fileId);
      });

      this.docs.set(key, docEntry);
      return docEntry;
    })();

    this.loading.set(key, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.loading.delete(key);
    }
  }

  async getOrCreateDoc(workspaceId, fileId) {
    const entry = await this.getOrCreateEntry(workspaceId, fileId);
    return entry.ydoc;
  }

  scheduleSave(workspaceId, fileId, delayMs = 3000) {
    const key = this.getKey(workspaceId, fileId);
    const docEntry = this.docs.get(key);
    if (!docEntry) return;

    if (docEntry.saveTimeout) {
      clearTimeout(docEntry.saveTimeout);
    }

    docEntry.saveTimeout = setTimeout(() => {
      docEntry.saveTimeout = null;
      this.persistEntry(docEntry).catch((err) => {
        console.error(`[DocumentManager] Debounced save failed for ${key}:`, err);
      });
    }, delayMs);
  }

  async persistEntry(docEntry) {
    if (docEntry.saveTimeout) {
      clearTimeout(docEntry.saveTimeout);
      docEntry.saveTimeout = null;
    }
    if (!docEntry.dirty) return true;

    // Clear the flag before the async write so edits that arrive meanwhile re-mark it
    docEntry.dirty = false;
    const ok = await documentPersistence.persistDocument(docEntry.workspaceId, docEntry.fileId, docEntry.ydoc);
    if (ok) {
      docEntry.lastSaved = Date.now();
    } else {
      docEntry.dirty = true;
    }
    return ok;
  }

  async applyClientUpdate(workspaceId, fileId, updateBuffer) {
    const ydoc = await this.getOrCreateDoc(workspaceId, fileId);
    Y.applyUpdate(ydoc, updateBuffer);
    return ydoc;
  }

  async getEncodedState(workspaceId, fileId) {
    const ydoc = await this.getOrCreateDoc(workspaceId, fileId);
    return Y.encodeStateAsUpdate(ydoc);
  }

  /**
   * Persist one document immediately (if it is loaded and has pending changes).
   */
  async flushDoc(workspaceId, fileId) {
    const docEntry = this.docs.get(this.getKey(workspaceId, fileId));
    if (!docEntry) return true;
    return this.persistEntry(docEntry);
  }

  /**
   * Persist all loaded documents with pending changes, optionally limited to one workspace.
   */
  async flushAll(workspaceId = null) {
    for (const docEntry of this.docs.values()) {
      if (workspaceId && docEntry.workspaceId !== String(workspaceId)) continue;
      await this.persistEntry(docEntry);
    }
  }

  /**
   * Flush and unload a document from memory (e.g. when nobody is editing it anymore).
   */
  async evict(workspaceId, fileId, isStillUnused = () => true) {
    const key = this.getKey(workspaceId, fileId);
    const docEntry = this.docs.get(key);
    if (!docEntry) return;
    await this.persistEntry(docEntry);
    // A new client may have re-joined while we were saving; keep it loaded in that case
    if (this.docs.get(key) === docEntry && !docEntry.dirty && isStillUnused()) {
      this.docs.delete(key);
      docEntry.ydoc.destroy();
    }
  }

  /**
   * Drop in-memory documents (without persisting) for files that were deleted,
   * and remove their stored Yjs snapshots.
   */
  async discardDocs(workspaceId, fileIds = []) {
    for (const fileId of fileIds) {
      const key = this.getKey(workspaceId, fileId);
      const docEntry = this.docs.get(key);
      if (docEntry) {
        if (docEntry.saveTimeout) clearTimeout(docEntry.saveTimeout);
        this.docs.delete(key);
        docEntry.ydoc.destroy();
      }
    }
    await documentPersistence.deleteSnapshots(workspaceId, fileIds);
  }

  /**
   * Replace the full text of a document (used by revision restore). Updates the live
   * Y.Doc if loaded so connected clients receive the change, and persists it.
   * Returns the binary Yjs update describing the change (or null if not loaded).
   */
  async replaceContent(workspaceId, fileId, content) {
    const docEntry = this.docs.get(this.getKey(workspaceId, fileId));
    if (!docEntry) return null;

    let capturedUpdate = null;
    const captureUpdate = (update) => {
      capturedUpdate = capturedUpdate ? Y.mergeUpdates([capturedUpdate, update]) : update;
    };

    docEntry.ydoc.on('update', captureUpdate);
    try {
      const ytext = docEntry.ydoc.getText('monaco');
      docEntry.ydoc.transact(() => {
        ytext.delete(0, ytext.length);
        ytext.insert(0, content || '');
      }, 'server-restore');
    } finally {
      docEntry.ydoc.off('update', captureUpdate);
    }

    await this.persistEntry(docEntry);
    return capturedUpdate;
  }
}

module.exports = new DocumentManager();
