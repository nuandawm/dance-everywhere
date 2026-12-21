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
    // We return a temporary object or promise in a real app, 
    // but the existing code might expect a synchronous return.
    // However, since we are moving to async, the UI should ideally handle it.
    // For now, we'll return a placeholder that matches the shape if possible, 
    // but really we rely on the 'sessionUpdated' event which will come back shortly.
    // The original code returned the user object immediately.
    // Let's return a provisional object.
    const endTime = new Date(Date.now() + durationMinutes * 60000);
    return {
      id: 'current-user',
      location: userLocation,
      startTime: new Date(),
      endTime: endTime,
      isCurrentUser: true,
    };
  }

  // Stop the current user's session
  stopSession() {
    if (this.currentUser) {
      socketService.send('stopSession', { userId: this.currentUser.id });
    }
    this.currentUser = null;
    // The server will send sessionUpdated(null), but we can clear locally too
    this.emit('sessionUpdated', null);
    this.emit('usersUpdated', []);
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
