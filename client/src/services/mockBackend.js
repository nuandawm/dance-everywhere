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
    this.events[event] = this.events[event].filter(l => l !== listener);
  }

  emit(event, ...args) {
    if (this.events[event]) {
      this.events[event].forEach(listener => listener(...args));
    }
  }

  removeAllListeners() {
    this.events = {};
  }
}

class MockBackend extends EventEmitter {
  constructor() {
    super();
    this.currentUser = null;

    // Connect to WebSocket
    socketService.connect();

    // Helper to parse dates
    const parseUserDates = (user) => {
      if (!user) return null;
      return {
        ...user,
        startTime: user.startTime ? new Date(user.startTime) : null,
        endTime: user.endTime ? new Date(user.endTime) : null,
      };
    };

    const parseMessageDates = (msg) => {
      if (!msg) return null;
      return {
        ...msg,
        timestamp: msg.timestamp ? new Date(msg.timestamp) : null
      };
    };

    // Listen to socket events and re-emit
    socketService.on('sessionUpdated', (user) => {
      const parsedUser = parseUserDates(user);
      this.currentUser = parsedUser;
      this.emit('sessionUpdated', parsedUser);
    });

    socketService.on('usersUpdated', (users) => {
      const parsedUsers = users.map(parseUserDates);
      this.emit('usersUpdated', parsedUsers);
    });

    socketService.on('newMessage', (message) => {
      this.emit('newMessage', parseMessageDates(message));
    });

    socketService.on('userEnteredProximity', (user) => {
      this.emit('userEnteredProximity', parseUserDates(user));
    });
  }

  // Start a session for the current user
  startSession(userLocation, durationMinutes) {
    socketService.send('startSession', { userLocation, durationMinutes });
  }

  // Stop the current user's session
  stopSession() {
    if (!this.currentUser) return;

    if (socketService.isConnected) {
      socketService.send('stopSession', { userId: this.currentUser.id });
    } else {
      // Offline fallback so the UI does not stay stuck in an active session
      this.currentUser = null;
      this.emit('sessionUpdated', null);
      this.emit('usersUpdated', []);
    }
  }

  // Update current user location
  updateLocation(location) {
    if (this.currentUser) {
      this.currentUser.location = location;
      socketService.send('updateLocation', { userId: this.currentUser.id, location });
    }
  }

  // Send a message
  sendMessage(text) {
    if (!this.currentUser) return;
    socketService.send('sendMessage', { userId: this.currentUser.id, text });
  }
}

export const mockBackend = new MockBackend();
