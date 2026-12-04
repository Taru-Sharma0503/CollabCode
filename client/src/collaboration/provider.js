import * as Y from 'yjs';
import { SOCKET_EVENTS } from '../../../shared/contracts/socketEvents';

// Convert binary <-> base64 in chunks. `String.fromCharCode(...bytes)` throws
// "Maximum call stack size exceeded" for large updates (e.g. pasting a big file).
function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class SocketIOYjsProvider {
  constructor({ workspaceId, fileId, ydoc, socket }) {
    this.workspaceId = workspaceId;
    this.fileId = fileId;
    this.ydoc = ydoc;
    this.socket = socket;
    this.connected = false;
    this.synced = false;
    this.hasSyncedOnce = false;
    this.destroyed = false;
    this.listeners = new Map();

    this.onDocUpdate = this.handleDocUpdate.bind(this);
    this.onServerSync = this.handleServerSync.bind(this);
    this.onReconnect = this.handleReconnect.bind(this);
    this.onDisconnect = this.handleDisconnect.bind(this);

    this.init();
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    // If already synced, fire immediately
    if (event === 'synced' && this.synced) {
      callback(true);
    }
    if (event === 'status') {
      callback(this.synced ? 'synced' : 'connecting');
    }
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(callback);
    }
  }

  emit(event, ...args) {
    if (this.listeners.has(event)) {
      for (const cb of this.listeners.get(event)) {
        try {
          cb(...args);
        } catch (err) {
          console.error(`[YjsProvider] Listener error on "${event}":`, err);
        }
      }
    }
  }

  init() {
    if (!this.socket) {
      console.warn('[YjsProvider] No socket available; document will not be synchronized.');
      return;
    }

    // 1. Listen for local Yjs updates and send to server
    this.ydoc.on('update', this.onDocUpdate);

    // 2. Listen for remote sync events
    this.socket.on(SOCKET_EVENTS.DOCUMENT_SYNC, this.onServerSync);
    this.socket.on('connect', this.onReconnect);
    this.socket.on('disconnect', this.onDisconnect);

    // 3. Join the document room
    this.joinDocument();
  }

  joinDocument() {
    if (!this.socket || !this.socket.connected) return;

    this.socket.emit(
      SOCKET_EVENTS.DOCUMENT_JOIN,
      { workspaceId: this.workspaceId, fileId: this.fileId },
      (response) => {
        if (this.destroyed) return;
        if (response?.ok) {
          if (response.initialUpdate) {
            try {
              Y.applyUpdate(this.ydoc, base64ToUint8(response.initialUpdate), 'server');
            } catch (err) {
              console.error('[YjsProvider] Failed to apply initial update:', err);
            }
          }

          // After a reconnect, push our full state so edits made while offline are
          // not lost (applying already-known updates is a no-op on the server).
          if (this.hasSyncedOnce) {
            this.socket.emit(SOCKET_EVENTS.DOCUMENT_SYNC, {
              workspaceId: this.workspaceId,
              fileId: this.fileId,
              update: uint8ToBase64(Y.encodeStateAsUpdate(this.ydoc))
            });
          }

          this.synced = true;
          this.hasSyncedOnce = true;
          this.connected = true;
          this.emit('synced', true);
          this.emit('status', 'synced');
        } else {
          console.warn('[YjsProvider] Failed to join document:', response?.error);
          this.emit('status', 'error');
          this.emit('error', response?.error || 'Failed to join document');
        }
      }
    );
  }

  handleDocUpdate(update, origin) {
    // If update originated from server, do not echo back
    if (origin === 'server') return;

    // Do NOT broadcast local updates until we have synchronized with the server
    if (!this.synced) return;

    if (this.socket && this.socket.connected) {
      const base64Update = uint8ToBase64(update);
      this.socket.emit(SOCKET_EVENTS.DOCUMENT_SYNC, {
        workspaceId: this.workspaceId,
        fileId: this.fileId,
        update: base64Update
      });
    }
  }

  handleServerSync(data) {
    if (data.workspaceId === this.workspaceId && data.fileId === this.fileId) {
      try {
        Y.applyUpdate(this.ydoc, base64ToUint8(data.update), 'server');
      } catch (err) {
        console.error('[YjsProvider] Failed to apply server sync:', err);
      }
    }
  }

  handleReconnect() {
    this.synced = false;
    this.emit('status', 'connecting');
    this.joinDocument();
  }

  handleDisconnect() {
    this.synced = false;
    this.emit('status', 'offline');
  }

  destroy() {
    this.destroyed = true;
    this.ydoc.off('update', this.onDocUpdate);
    if (!this.socket) {
      this.listeners.clear();
      return;
    }
    this.socket.off(SOCKET_EVENTS.DOCUMENT_SYNC, this.onServerSync);
    this.socket.off('connect', this.onReconnect);
    this.socket.off('disconnect', this.onDisconnect);
    this.listeners.clear();

    if (this.socket && this.socket.connected) {
      this.socket.emit(SOCKET_EVENTS.DOCUMENT_LEAVE, {
        workspaceId: this.workspaceId,
        fileId: this.fileId
      });
    }
  }
}
