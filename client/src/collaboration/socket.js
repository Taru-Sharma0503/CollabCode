import { io } from 'socket.io-client';
import { getAccessToken, refreshAccessToken, API_BASE_URL } from '../services/apiClient';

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
      // The handshake was refused because the access token expired: refresh it and retry.
      if (/authentication token/i.test(err.message)) reconnectWithFreshToken(socket);
    });

    // The server closes sockets when the access token expires or the session is signed out.
    // Socket.IO doesn't retry those on its own, so refresh once and reconnect; if the refresh
    // fails, the session really is over and the socket stays closed.
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') reconnectWithFreshToken(socket);
    });
  } else if (!socket.connected && !socket.active) {
    socket.connect();
  }

  return socket;
}

let reconnecting = false;

function reconnectWithFreshToken(target) {
  if (reconnecting) return;
  reconnecting = true;
  refreshAccessToken()
    .then(() => {
      if (socket === target && !target.connected) target.connect();
    })
    .catch(() => {
      console.warn('[Socket] Session ended; staying disconnected.');
    })
    .finally(() => {
      reconnecting = false;
    });
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
