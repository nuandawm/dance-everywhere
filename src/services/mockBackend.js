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

  emit(event, ...args) {
    if (this.events[event]) {
      this.events[event].forEach(listener => listener(...args));
    }
  }

  removeAllListeners() {
    this.events = {};
  }
}


// Simulation constants
const SIMULATION_INTERVAL = 2000; // Update every 2 seconds
const PROXIMITY_RADIUS = 500; // meters
const MOCK_USERS_COUNT = 5;

class MockBackend extends EventEmitter {
  constructor() {
    super();
    this.activeSessions = new Map();
    this.currentUser = null;
    this.simulationInterval = null;
    this.messages = [];
  }

  // Start a session for the current user
  startSession(userLocation, durationMinutes) {
    const endTime = new Date(Date.now() + durationMinutes * 60000);
    this.currentUser = {
      id: 'current-user',
      location: userLocation,
      startTime: new Date(),
      endTime: endTime,
      isCurrentUser: true,
    };

    this.emit('sessionUpdated', this.currentUser);
    this.startSimulation();
    return this.currentUser;
  }

  // Stop the current user's session
  stopSession() {
    this.currentUser = null;
    this.stopSimulation();
    this.emit('sessionUpdated', null);
    this.activeSessions.clear();
    this.messages = [];
    this.emit('usersUpdated', []);
  }

  // Update current user location
  updateLocation(location) {
    if (this.currentUser) {
      this.currentUser.location = location;
      this.checkProximity();
    }
  }

  // Send a message
  sendMessage(text) {
    if (!this.currentUser) return;

    const message = {
      id: Date.now().toString(),
      senderId: this.currentUser.id,
      text,
      timestamp: new Date(),
      isMe: true
    };

    this.messages.push(message);
    this.emit('newMessage', message);

    // Simulate random reply
    if (Math.random() > 0.5 && this.activeSessions.size > 0) {
      setTimeout(() => {
        const randomUser = Array.from(this.activeSessions.values())[Math.floor(Math.random() * this.activeSessions.size)];
        this.receiveMockMessage(randomUser, "Hey! I'm nearby too!");
      }, 2000);
    }
  }

  receiveMockMessage(user, text) {
    const message = {
      id: Date.now().toString() + Math.random(),
      senderId: user.id,
      senderName: `User ${user.id.substr(0, 4)}`,
      text,
      timestamp: new Date(),
      isMe: false
    };
    this.messages.push(message);
    this.emit('newMessage', message);
  }

  // --- Simulation Logic ---

  startSimulation() {
    if (this.simulationInterval) return;

    // Generate initial mock users
    this.generateMockUsers();

    this.simulationInterval = setInterval(() => {
      this.moveMockUsers();
      this.checkProximity();
    }, SIMULATION_INTERVAL);
  }

  stopSimulation() {
    if (this.simulationInterval) {
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }
  }

  generateMockUsers() {
    if (!this.currentUser) return;

    const baseLat = this.currentUser.location.lat;
    const baseLng = this.currentUser.location.lng;

    for (let i = 0; i < MOCK_USERS_COUNT; i++) {
      const id = `user-${Math.random().toString(36).substr(2, 9)}`;
      // Random position within ~1km
      const lat = baseLat + (Math.random() - 0.5) * 0.01;
      const lng = baseLng + (Math.random() - 0.5) * 0.01;

      this.activeSessions.set(id, {
        id,
        location: { lat, lng },
        startTime: new Date(Date.now() - Math.random() * 1000000),
        endTime: new Date(Date.now() + Math.random() * 1000000),
      });
    }
    this.emit('usersUpdated', Array.from(this.activeSessions.values()));
  }

  moveMockUsers() {
    this.activeSessions.forEach((user, id) => {
      // Random walk
      user.location.lat += (Math.random() - 0.5) * 0.0005;
      user.location.lng += (Math.random() - 0.5) * 0.0005;
    });
    this.emit('usersUpdated', Array.from(this.activeSessions.values()));
  }

  checkProximity() {
    if (!this.currentUser) return;

    this.activeSessions.forEach((user) => {
      const distance = this.getDistance(
        this.currentUser.location,
        user.location
      );

      if (distance <= PROXIMITY_RADIUS) {
        if (!user.inProximity) {
          user.inProximity = true;
          this.emit('userEnteredProximity', user);
        }
      } else {
        user.inProximity = false;
      }
    });
  }

  // Haversine formula for distance in meters
  getDistance(loc1, loc2) {
    const R = 6371e3; // metres
    const φ1 = loc1.lat * Math.PI / 180;
    const φ2 = loc2.lat * Math.PI / 180;
    const Δφ = (loc2.lat - loc1.lat) * Math.PI / 180;
    const Δλ = (loc2.lng - loc1.lng) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) *
      Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }
}

export const mockBackend = new MockBackend();
