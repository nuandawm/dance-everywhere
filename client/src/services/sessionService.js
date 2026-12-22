import { socketService } from './socketService';

// Simple EventEmitter implementation for browser
class EventEmitter {
  constructor() {
    this.events = {};
  }

  on(event, listener) {
    if (!this.events[event]) {
      this.events[event] = [];
    }
    this.events[event].push(listener);
  }

  off(event, listener) {
    if (!this.events[event]) return;
    this.events[event] = this.events[event].filter((l) => l !== listener);
  }

  emit(event, ...args) {
    if (this.events[event]) {
      this.events[event].forEach((listener) => listener(...args));
    }
  }

  removeAllListeners() {
    this.events = {};
  }
}

function parseSessionDates(session) {
  if (!session) return null;
  return {
    ...session,
    startTime: session.startTime ? new Date(session.startTime) : null,
    endTime: session.endTime ? new Date(session.endTime) : null,
  };
}

function parseMessageDates(msg) {
  if (!msg) return null;
  return {
    ...msg,
    timestamp: msg.timestamp ? new Date(msg.timestamp) : null,
  };
}

class SessionService extends EventEmitter {
  constructor() {
    super();
    this.currentUser = null;
    this.hostSessions = [];
    this.eligibleSessionIds = [];
    this.lastKnownLocation = null;

    // Connect to WebSocket
    socketService.connect();

    // Re-sync transient location eligibility on reconnect (never persisted server-side)
    socketService.on('connected', () => {
      if (this.lastKnownLocation) {
        socketService.send('updateLocation', { location: this.lastKnownLocation });
      }
    });

    socketService.on('sessionUpdated', (session) => {
      const parsedSession = parseSessionDates(session);
      this.currentUser = parsedSession;
      this.emit('sessionUpdated', parsedSession);
    });

    socketService.on('hostsUpdated', (hosts) => {
      const parsedHosts = Array.isArray(hosts) ? hosts.map(parseSessionDates) : [];
      this.hostSessions = parsedHosts;
      this.emit('hostsUpdated', parsedHosts);
    });

    socketService.on('eligibleSessionsUpdated', (sessionIds) => {
      const parsedIds = Array.isArray(sessionIds) ? sessionIds : [];
      this.eligibleSessionIds = parsedIds;
      this.emit('eligibleSessionsUpdated', parsedIds);
    });

    socketService.on('sessionMessages', (data) => {
      const payload = {
        sessionId: data?.sessionId ?? null,
        messages: Array.isArray(data?.messages) ? data.messages.map(parseMessageDates) : [],
      };
      this.emit('sessionMessages', payload);
    });

    socketService.on('newMessage', (message) => {
      this.emit('newMessage', parseMessageDates(message));
    });

    socketService.on('sessionChatError', (error) => {
      this.emit('sessionChatError', error);
    });

    socketService.on('hostEnteredProximity', (host) => {
      this.emit('hostEnteredProximity', parseSessionDates(host));
    });
  }

  // Start a public Host session (explicitly opt in to sharing location & range)
  startSession(userLocation, durationMinutes, rangeMeters) {
    this.lastKnownLocation = userLocation;
    socketService.send('startSession', { userLocation, durationMinutes, rangeMeters });
  }

  // Stop the current user's Host session and revert to private Visitor mode
  stopSession() {
    if (!this.currentUser) return;

    if (socketService.isConnected) {
      socketService.send('stopSession', {});
    } else {
      // Offline fallback so the UI does not stay stuck in an active Host session
      this.currentUser = null;
      this.emit('sessionUpdated', null);
    }
  }

  // Update current user's location (Host updates public pin; Visitor is transient & private)
  updateLocation(location) {
    if (!location) return;
    this.lastKnownLocation = location;
    if (this.currentUser) {
      this.currentUser = { ...this.currentUser, location };
    }
    socketService.send('updateLocation', { location });
  }

  // Request message history for a Host session (server enforces in-range access)
  requestSessionMessages(sessionId) {
    if (!sessionId) return;
    socketService.send('getSessionMessages', { sessionId });
  }

  // Send a message to a specific Host session (server enforces in-range access)
  sendMessage(sessionId, text) {
    if (!sessionId) return;
    socketService.send('sendMessage', { sessionId, text });
  }
}

export const sessionService = new SessionService();
