import { defineStore } from 'pinia';
import { io, type Socket } from 'socket.io-client';
import { ref } from 'vue';
import { api } from '../api/client';
import type { LiveNotification } from '../api/types';

/** Real-time notifications from the notifications service (WebSocket). */
export const useLive = defineStore('live', () => {
  const toasts = ref<(LiveNotification & { key: number })[]>([]);
  const connected = ref(false);
  const listeners = new Set<(n: LiveNotification) => void>();
  let socket: Socket | null = null;
  let key = 0;

  function connect() {
    if (socket || !api.token) return;
    socket = io(import.meta.env.VITE_NOTIFICATIONS_URL ?? '', {
      path: '/ws',
      transports: ['websocket'],
      // A fresh token on every (re)connection attempt.
      auth: (cb) => cb({ token: api.token }),
    });
    socket.on('ready', () => (connected.value = true));
    socket.on('disconnect', () => (connected.value = false));
    socket.on('session_expired', async () => {
      await api.refresh();
      socket?.connect();
    });
    socket.on('notification', (n: LiveNotification) => {
      const toast = { ...n, key: ++key };
      toasts.value = [toast, ...toasts.value].slice(0, 4);
      setTimeout(() => dismiss(toast.key), 6000);
      listeners.forEach((l) => l(n));
    });
  }

  function disconnect() {
    socket?.disconnect();
    socket = null;
    connected.value = false;
  }

  function dismiss(k: number) {
    toasts.value = toasts.value.filter((t) => t.key !== k);
  }

  function onNotification(listener: (n: LiveNotification) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { toasts, connected, connect, disconnect, dismiss, onNotification };
});
