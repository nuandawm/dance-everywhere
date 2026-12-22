import { socketService } from './socketService';
import { loadGuestProfile, saveGuestProfile, clearGuestProfile } from '../utils/guestProfile';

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

const LOCATION_THROTTLE_MS = 3000;
const LOCATION_MIN_DISTANCE_METERS = 10;

function getDistanceMeters(loc1, loc2) {
  const R = 6371e3;
  const phi1 = (loc1.lat * Math.PI) / 180;
  const phi2 = (loc2.lat * Math.PI) / 180;
  const dPhi = ((loc2.lat - loc1.lat) * Math.PI) / 180;
  const dLambda = ((loc2.lng - loc1.lng) * Math.PI) / 180;

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

class SessionService extends EventEmitter {
  constructor() {
    super();
    this.currentUser = null;
    this.hostSessions = [];
    this.eligibleSessionIds = [];
    this.lastKnownLocation = null;
    this.lastSentLocation = null;
    this.lastSentAt = 0;
    this.activeHostRecovery = null;
    this.guestProfile = loadGuestProfile();

    // Connect to WebSocket
    socketService.connect();

    socketService.on('statusChanged', (status) => {
      this.emit('connectionStatusChanged', status);
    });

    // Re-sync active Host session or transient Visitor location eligibility on reconnect
    socketService.on('connected', () => {
      if (this.guestProfile.nickname || this.guestProfile.avatar) {
        socketService.send('updateProfile', { profile: this.guestProfile });
      }

      const recovery = this.activeHostRecovery;
      const recoveryEndMs = recovery?.endTime instanceof Date ? recovery.endTime.getTime() : 0;

      if (recovery && recoveryEndMs > Date.now() + 5000 && this.lastKnownLocation) {
        socketService.send('startSession', {
          userLocation: this.lastKnownLocation,
          rangeMeters: recovery.rangeMeters,
          endTime: recovery.endTime.toISOString(),
          profile: this.guestProfile,
          danceStyles: recovery.danceStyles || [],
          skillLevel: recovery.skillLevel || 'all',
          spotNote: recovery.spotNote || '',
          isApproximateLocation: Boolean(recovery.isApproximateLocation),
        });
      } else {
        if (recovery && recoveryEndMs <= Date.now() + 5000) {
          this.activeHostRecovery = null;
          this.currentUser = null;
          this.emit('sessionUpdated', null);
        }
        if (this.lastKnownLocation) {
          socketService.send('updateLocation', { location: this.lastKnownLocation });
        }
      }
    });

    socketService.on('sessionUpdated', (session) => {
      const parsedSession = parseSessionDates(session);
      this.currentUser = parsedSession;
      if (parsedSession) {
        this.activeHostRecovery = {
          rangeMeters: parsedSession.rangeMeters,
          endTime: parsedSession.endTime,
          danceStyles: parsedSession.danceStyles || [],
          skillLevel: parsedSession.skillLevel || 'all',
          spotNote: parsedSession.spotNote || '',
          isApproximateLocation: Boolean(parsedSession.isApproximateLocation),
        };
      } else if (socketService.isConnected) {
        this.activeHostRecovery = null;
      }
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

    socketService.on('sessionError', (error) => {
      if (!this.currentUser) {
        this.activeHostRecovery = null;
      }
      this.emit('sessionError', error);
    });

    socketService.on('hostEnteredProximity', (host) => {
      this.emit('hostEnteredProximity', parseSessionDates(host));
    });

    socketService.on('reportSubmitted', (receipt) => {
      this.emit('reportSubmitted', receipt);
    });
  }

  getConnectionStatus() {
    return socketService.getStatus();
  }

  reconnect() {
    socketService.reconnectNow();
  }

  getGuestProfile() {
    return this.guestProfile;
  }

  updateGuestProfile(profile) {
    this.guestProfile = saveGuestProfile(profile);
    socketService.send('updateProfile', { profile: this.guestProfile });
    this.emit('guestProfileUpdated', this.guestProfile);
    return this.guestProfile;
  }

  resetGuestProfile() {
    this.guestProfile = clearGuestProfile();
    socketService.send('updateProfile', { profile: this.guestProfile });
    this.emit('guestProfileUpdated', this.guestProfile);
    return this.guestProfile;
  }

  // Start a public Host session (explicitly opt in to sharing location & range)
  startSession(userLocation, durationMinutes, rangeMeters, attributes = {}) {
    const danceStyles = Array.isArray(attributes.danceStyles) ? attributes.danceStyles : [];
    const skillLevel = attributes.skillLevel || 'all';
    const spotNote = typeof attributes.spotNote === 'string' ? attributes.spotNote : '';
    const isApproximateLocation = Boolean(attributes.isApproximateLocation);

    this.lastKnownLocation = userLocation;
    this.lastSentLocation = userLocation;
    this.lastSentAt = Date.now();
    this.activeHostRecovery = {
      rangeMeters,
      endTime: new Date(Date.now() + durationMinutes * 60000),
      danceStyles,
      skillLevel,
      spotNote,
      isApproximateLocation,
    };
    socketService.send('startSession', {
      userLocation,
      durationMinutes,
      rangeMeters,
      profile: this.guestProfile,
      danceStyles,
      skillLevel,
      spotNote,
      isApproximateLocation,
    });
  }

  // Extend the current user's active Host session duration
  extendSession(additionalMinutes = 15) {
    if (!this.currentUser) return;
    socketService.send('extendSession', { additionalMinutes });
  }

  // Stop the current user's Host session and revert to private Visitor mode
  stopSession() {
    this.activeHostRecovery = null;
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
  updateLocation(location, { force = false } = {}) {
    if (!location) return;
    this.lastKnownLocation = location;
    if (this.currentUser) {
      this.currentUser = { ...this.currentUser, location };
    }

    const now = Date.now();
    const shouldSend =
      force ||
      !this.lastSentLocation ||
      now - this.lastSentAt >= LOCATION_THROTTLE_MS ||
      getDistanceMeters(this.lastSentLocation, location) >= LOCATION_MIN_DISTANCE_METERS;

    if (!shouldSend) return;

    this.lastSentLocation = location;
    this.lastSentAt = now;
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
    socketService.send('sendMessage', { sessionId, text, profile: this.guestProfile });
  }

  // Submit a moderation report (never includes reporter or Visitor coordinates)
  reportContent({ targetType, targetId, sessionId, reason, details }) {
    if (!targetType || !targetId) return;
    socketService.send('reportContent', { targetType, targetId, sessionId, reason, details });
  }
}

export const sessionService = new SessionService();
