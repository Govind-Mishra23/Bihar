import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { TOKEN_KEY, SOCKET_URL } from '@/utils/constants';

/**
 * useSocket — manages a Socket.io connection for real-time updates.
 *
 * DESIGN
 * ──────
 * • The socket is created ONCE per hook instance and stored in a ref so
 *   React renders don't reconnect on every re-render.
 * • The hook accepts an optional `room` string.  After successful connection
 *   it emits `join:room` so the server can route targeted events.
 * • `subscribe(event, handler)` returns an unsubscribe function, making it
 *   easy to register event listeners from child components without leaking.
 * • The socket is automatically disconnected when the component unmounts or
 *   when `enabled` becomes false.
 *
 * AUTHENTICATION
 * ──────────────
 * The backend socket.io auth middleware reads `socket.handshake.auth.token`.
 * We pass the access token stored in localStorage on every new connection.
 * If the user logs out and the token is cleared, the next connection attempt
 * will fail and the socket will remain disconnected.
 *
 * @param   {object}   options
 * @param   {string}   [options.room]     Room to join after connecting.
 *                                        e.g. `district:${districtId}`
 * @param   {boolean}  [options.enabled=true]  Connect when true; disconnect when false.
 * @returns {{
 *   socket:     import('socket.io-client').Socket | null,
 *   connected:  boolean,
 *   subscribe:  (event: string, handler: Function) => () => void,
 * }}
 *
 * @example
 * const { connected, subscribe } = useSocket({ room: `district:${districtId}` });
 *
 * useEffect(() => {
 *   return subscribe('report:new', (report) => {
 *     setReports(prev => [report, ...prev]);
 *   });
 * }, [subscribe]);
 */
export function useSocket({ room, enabled = true } = {}) {
  const socketRef   = useRef(null);
  const [connected, setConnected] = useState(false);

  // ── Create / destroy socket ──────────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;

    const token = localStorage.getItem(TOKEN_KEY);

    const socket = io(SOCKET_URL, {
      auth:               { token },
      // polling first so Vite's HTTP proxy completes the socket.io handshake
      // before the WS upgrade — raw WebSocket-first fails through Vite proxy
      transports:         ['polling', 'websocket'],
      reconnectionDelay:  1_000,
      reconnectionDelayMax: 5_000,
      reconnectionAttempts: 10,
      timeout:            10_000,
      autoConnect:        true,
      withCredentials:    true,   // send httpOnly refresh cookie for WS upgrade
    });

    socketRef.current = socket;

    // ── Connection lifecycle ──────────────────────────────────────────────
    socket.on('connect', () => {
      setConnected(true);

      // Join a jurisdiction room if one was specified
      if (room) {
        socket.emit('join:room', { room });
      }
    });

    socket.on('disconnect', () => setConnected(false));

    socket.on('connect_error', (err) => {
      console.warn('[Socket] Connection error:', err.message);
      setConnected(false);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, room]); // reconnect when room changes

  // ── subscribe helper ─────────────────────────────────────────────────────
  /**
   * Register an event listener on the socket.
   * Returns an unsubscribe function for use in useEffect cleanup.
   *
   * @param   {string}    event
   * @param   {Function}  handler
   * @returns {() => void} unsubscribe
   */
  const subscribe = useCallback((event, handler) => {
    const socket = socketRef.current;
    if (!socket) return () => {};

    socket.on(event, handler);
    return () => socket.off(event, handler);
  }, []); // stable reference — socket lives in ref

  return {
    socket:    socketRef.current,
    connected,
    subscribe,
  };
}

export default useSocket;
