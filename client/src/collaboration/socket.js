import { io } from 'socket.io-client';
import { getAccessToken, API_BASE_URL } from '../services/apiClient';

let socket = null;

export function getSocket() {
  if (!getAccessToken()) {
    disconnectSocket();
    return null;
  }

  if (!socket) {
    socket = io(API_BASE_URL || '/', {
      // Function form: evaluated on every (re)connection attempt, so reconnects use the
      // current access token instead of the one that was valid when the socket was created.
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000
    });

    socket.on('connect', () => {
      console.log('[Socket] Connected with ID:', socket.id);
    });

    socket.on('connect_error', (err) => {
      console.warn('[Socket] Connection error:', err.message);
    });
  } else if (!socket.connected && !socket.active) {
    socket.connect();
  }

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
