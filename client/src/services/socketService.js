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
        this.pendingQueue = [];
    }

    connect() {
        if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
            return;
        }

        this.socket = new WebSocket(getWebSocketUrl());

        this.socket.onopen = () => {
            console.log('WebSocket connected');
            this.isConnected = true;
            this.flushQueue();
            this.emit('connected');
        };

        this.socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                this.emit(data.type, data.payload);
            } catch (e) {
                console.error('Failed to parse WebSocket message:', e);
            }
        };

        this.socket.onclose = () => {
            console.log('WebSocket disconnected');
            this.isConnected = false;
            this.emit('disconnected');
            // Auto-reconnect logic could go here
            setTimeout(() => this.connect(), 3000);
        };

        this.socket.onerror = (error) => {
            console.error('WebSocket error:', error);
        };
    }

    send(type, payload) {
        const message = JSON.stringify({ type, payload });
        if (this.isConnected && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(message);
        } else {
            this.pendingQueue.push(message);
        }
    }

    flushQueue() {
        while (this.pendingQueue.length > 0 && this.isConnected) {
            const message = this.pendingQueue.shift();
            this.socket.send(message);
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
