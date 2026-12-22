const BASE_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 10000;

function getWebSocketUrl() {
    if (import.meta.env.VITE_WS_URL) {
        return import.meta.env.VITE_WS_URL;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.hostname || 'localhost';
    const port = import.meta.env.VITE_WS_PORT || '8080';
    return `${protocol}//${host}:${port}`;
}

class SocketService {
    constructor() {
        this.socket = null;
        this.listeners = {};
        this.isConnected = false;
        this.status = 'disconnected';
        this.pendingQueue = [];
        this.reconnectAttempt = 0;
        this.reconnectTimer = null;
    }

    getStatus() {
        return this.status;
    }

    setStatus(nextStatus) {
        if (this.status === nextStatus) return;
        this.status = nextStatus;
        this.emit('statusChanged', nextStatus);
    }

    clearReconnectTimer() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    connect({ isReconnect = false } = {}) {
        if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
            return;
        }

        this.clearReconnectTimer();
        this.setStatus(isReconnect ? 'reconnecting' : 'connecting');

        let socket;
        try {
            socket = new WebSocket(getWebSocketUrl());
        } catch (error) {
            console.error('Failed to open WebSocket:', error);
            this.scheduleReconnect();
            return;
        }

        this.socket = socket;

        socket.onopen = () => {
            console.log('WebSocket connected');
            this.isConnected = true;
            this.reconnectAttempt = 0;
            this.clearReconnectTimer();
            this.setStatus('connected');
            this.flushQueue();
            this.emit('connected');
        };

        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                this.emit(data.type, data.payload);
            } catch (e) {
                console.error('Failed to parse WebSocket message:', e);
            }
        };

        socket.onclose = () => {
            console.log('WebSocket disconnected');
            this.isConnected = false;
            this.socket = null;
            // Drop stale queued location updates so reconnect sends only the freshest location once
            this.pendingQueue = this.pendingQueue.filter((item) => item.type !== 'updateLocation');
            this.emit('disconnected');
            this.scheduleReconnect();
        };

        socket.onerror = (error) => {
            console.error('WebSocket error:', error);
        };
    }

    scheduleReconnect() {
        if (this.reconnectTimer) return;
        this.setStatus('reconnecting');
        const delay = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * (2 ** this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect({ isReconnect: true });
        }, delay);
    }

    reconnectNow() {
        this.clearReconnectTimer();
        this.reconnectAttempt = 0;
        if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        this.connect({ isReconnect: true });
    }

    send(type, payload) {
        const serialized = JSON.stringify({ type, payload });
        if (this.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(serialized);
        } else if (type !== 'updateLocation') {
            this.pendingQueue.push({ type, serialized });
        }
    }

    flushQueue() {
        while (this.pendingQueue.length > 0 && this.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN) {
            const item = this.pendingQueue.shift();
            this.socket.send(item.serialized);
        }
    }

    on(event, callback) {
        if (!this.listeners[event]) {
            this.listeners[event] = [];
        }
        this.listeners[event].push(callback);
    }

    off(event, callback) {
        if (!this.listeners[event]) return;
        this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    }

    emit(event, payload) {
        if (this.listeners[event]) {
            this.listeners[event].forEach(callback => callback(payload));
        }
    }
}

export const socketService = new SocketService();
