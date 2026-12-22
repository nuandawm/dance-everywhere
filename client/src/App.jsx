import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import MapView from './components/Map/MapView';
import SessionControls from './components/Session/SessionControls';
import AreaChat from './components/Chat/AreaChat';
import NotificationToast from './components/Notifications/NotificationToast';
import { sessionService } from './services/sessionService';
import { Radar, MessageSquare, Map, EyeOff, Radio, Wifi, WifiOff, Volume2, VolumeX } from 'lucide-react';

const SOUND_ENABLED_KEY = 'danceeverywhere_sound_enabled';

function loadSoundPreference() {
  try {
    return window.localStorage.getItem(SOUND_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

function playProximityChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const tones = [523.25, 659.25];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.26);
    });

    setTimeout(() => {
      ctx.close?.().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

function showBrowserNotification(title, body) {
  try {
    if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
      new window.Notification(title, { body });
    }
  } catch {
    // Ignore notification errors
  }
}

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [hostSessions, setHostSessions] = useState([]);
  const [eligibleSessionIds, setEligibleSessionIds] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [messagesBySession, setMessagesBySession] = useState({});
  const [chatError, setChatError] = useState(null);
  const [notificationQueue, setNotificationQueue] = useState([]);
  const [soundEnabled, setSoundEnabled] = useState(loadSoundPreference);
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState(null);
  const [activeTab, setActiveTab] = useState('session');
  const [connectionStatus, setConnectionStatus] = useState(() => sessionService.getConnectionStatus());

  const currentUserIdRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);
  const notificationSeqRef = useRef(0);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const enqueueNotification = useCallback((title, message) => {
    const id = ++notificationSeqRef.current;
    setNotificationQueue((prev) => {
      if (prev.some((item) => item.title === title && item.message === message)) {
        return prev;
      }
      return [...prev, { id, title, message }];
    });
  }, []);

  const dismissCurrentNotification = useCallback(() => {
    setNotificationQueue((prev) => prev.slice(1));
  }, []);

  useEffect(() => {
    const handleSessionUpdated = (session) => {
      currentUserIdRef.current = session?.id ?? null;
      setCurrentUser(session);
      if (session?.id) {
        setSelectedSessionId(session.id);
      }
    };

    const handleHostsUpdated = (hosts) => {
      setHostSessions(hosts);
    };

    const handleEligibleSessionsUpdated = (ids) => {
      setEligibleSessionIds(ids);
      const allowedSet = new Set(ids);

      // Immediately drop cached messages for any session the user is no longer inside
      setMessagesBySession((prev) => {
        let changed = false;
        const next = {};
        for (const [sessionId, msgs] of Object.entries(prev)) {
          if (allowedSet.has(sessionId)) {
            next[sessionId] = msgs;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    const handleSessionMessages = ({ sessionId, messages }) => {
      if (!sessionId) return;
      setChatError(null);
      setMessagesBySession((prev) => ({
        ...prev,
        [sessionId]: messages,
      }));
    };

    const handleNewMessage = (msg) => {
      if (!msg?.sessionId) return;
      setMessagesBySession((prev) => {
        const existing = prev[msg.sessionId] || [];
        if (existing.some((item) => item.id === msg.id)) {
          return prev;
        }
        return {
          ...prev,
          [msg.sessionId]: [...existing, msg],
        };
      });
    };

    const handleSessionChatError = (error) => {
      setChatError(error?.message || 'Unable to access this session chat.');
    };

    const handleHostEnteredProximity = (host) => {
      // Host-to-Host proximity alerts only
      if (currentUserIdRef.current && host?.id) {
        const message = `Host ${host.id.slice(0, 4)} is nearby!`;
        enqueueNotification('Nearby Host', message);
        if (soundEnabledRef.current) {
          playProximityChime();
          showBrowserNotification('Nearby Host', message);
        }
      }
    };

    const handleConnectionStatusChanged = (status) => {
      setConnectionStatus(status);
    };

    sessionService.on('sessionUpdated', handleSessionUpdated);
    sessionService.on('hostsUpdated', handleHostsUpdated);
    sessionService.on('eligibleSessionsUpdated', handleEligibleSessionsUpdated);
    sessionService.on('sessionMessages', handleSessionMessages);
    sessionService.on('newMessage', handleNewMessage);
    sessionService.on('sessionChatError', handleSessionChatError);
    sessionService.on('hostEnteredProximity', handleHostEnteredProximity);
    sessionService.on('connectionStatusChanged', handleConnectionStatusChanged);

    return () => {
      sessionService.off('sessionUpdated', handleSessionUpdated);
      sessionService.off('hostsUpdated', handleHostsUpdated);
      sessionService.off('eligibleSessionsUpdated', handleEligibleSessionsUpdated);
      sessionService.off('sessionMessages', handleSessionMessages);
      sessionService.off('newMessage', handleNewMessage);
      sessionService.off('sessionChatError', handleSessionChatError);
      sessionService.off('hostEnteredProximity', handleHostEnteredProximity);
      sessionService.off('connectionStatusChanged', handleConnectionStatusChanged);
    };
  }, [enqueueNotification]);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_ENABLED_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      if (next && typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
        window.Notification.requestPermission?.().catch(() => {});
      }
      if (next) {
        playProximityChime();
      }
      return next;
    });
  };

  const eligibleSessions = useMemo(() => {
    const eligibleSet = new Set(eligibleSessionIds);
    return hostSessions.filter((host) => eligibleSet.has(host.id));
  }, [hostSessions, eligibleSessionIds]);

  const effectiveSelectedSessionId = useMemo(() => {
    if (selectedSessionId && eligibleSessions.some((s) => s.id === selectedSessionId)) {
      return selectedSessionId;
    }
    return eligibleSessions[0]?.id ?? null;
  }, [eligibleSessions, selectedSessionId]);

  useEffect(() => {
    if (!effectiveSelectedSessionId) return;
    sessionService.requestSessionMessages(effectiveSelectedSessionId);
  }, [effectiveSelectedSessionId]);

  const activeMessages = useMemo(() => {
    if (!effectiveSelectedSessionId) return [];
    return messagesBySession[effectiveSelectedSessionId] || [];
  }, [messagesBySession, effectiveSelectedSessionId]);

  const handleLocationSelect = useCallback((loc) => {
    setUserLocation(loc);
    sessionService.updateLocation(loc);
  }, []);

  const handleStartSession = (duration, rangeMeters) => {
    if (userLocation) {
      sessionService.startSession(userLocation, duration, rangeMeters);
    } else {
      alert(locationError || 'Waiting for location detection. Open the Map tab to check status or retry.');
    }
  };

  const handleStopSession = () => {
    // Keep hostSessions synced so the user continues viewing active Hosts as a Visitor
    sessionService.stopSession();
  };

  const handleSelectSession = (sessionId) => {
    setChatError(null);
    setSelectedSessionId(sessionId);
  };

  const handleSelectSessionFromMap = (sessionId) => {
    setChatError(null);
    setSelectedSessionId(sessionId);
    setActiveTab('session');
  };

  const handleSendMessage = (text) => {
    if (!effectiveSelectedSessionId) return;
    setChatError(null);
    sessionService.sendMessage(effectiveSelectedSessionId, text);
  };

  return (
    <div className="h-dvh bg-gradient-to-br from-gray-900 via-gray-800 to-black text-white overflow-hidden relative flex flex-col">
      <NotificationToast
        title="Nearby Host"
        notification={notificationQueue[0] ?? null}
        queueLength={notificationQueue.length}
        onClose={dismissCurrentNotification}
      />

      {/* Header */}
      <header className="w-full z-50 p-4 flex items-center justify-between bg-gray-900/50 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-violet-600 rounded-lg shadow-lg shadow-violet-500/20">
            <Radar size={24} className="text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            Dance<span className="text-violet-400">Everywhere</span>
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? 'Mute Host proximity alerts' : 'Enable Host proximity alert sound'}
            aria-label={soundEnabled ? 'Mute Host proximity alerts' : 'Enable Host proximity alert sound'}
            className={`p-1.5 rounded-full border text-xs transition-colors ${
              soundEnabled
                ? 'bg-violet-500/20 text-violet-200 border-violet-400/40'
                : 'bg-white/5 text-white/50 border-white/10 hover:text-white/80'
            }`}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          {connectionStatus === 'connected' ? (
            <span
              className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-400/20 text-[11px] font-medium flex items-center gap-1.5"
              title="Connected to server"
            >
              <Wifi size={12} />
              <span className="hidden sm:inline">Online</span>
            </span>
          ) : connectionStatus === 'connecting' || connectionStatus === 'reconnecting' ? (
            <span
              className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30 text-[11px] font-medium flex items-center gap-1.5 animate-pulse"
              title="Reconnecting to server"
            >
              <WifiOff size={12} />
              <span className="hidden sm:inline">Reconnecting…</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => sessionService.reconnect()}
              className="px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-200 border border-red-400/30 text-[11px] font-medium flex items-center gap-1.5 transition-colors"
              title="Disconnected — click to retry"
            >
              <WifiOff size={12} />
              <span>Offline · Retry</span>
            </button>
          )}

          {currentUser ? (
            <span className="px-3 py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30 text-xs font-medium flex items-center gap-1.5">
              <Radio size={12} className="text-amber-300 animate-pulse" />
              <span className="hidden sm:inline">Hosting · Discoverable</span>
              <span className="sm:hidden">Hosting</span>
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 text-xs font-medium flex items-center gap-1.5">
              <EyeOff size={12} />
              <span className="hidden sm:inline">Visitor · Private</span>
              <span className="sm:hidden">Private</span>
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 relative overflow-hidden">
        {/* Session & Chat Tab */}
        <div className={`absolute inset-0 flex flex-col p-4 gap-4 transition-opacity duration-300 ${activeTab === 'session' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}>
          <SessionControls
            currentUser={currentUser}
            onStartSession={handleStartSession}
            onExtendSession={(minutes) => sessionService.extendSession(minutes)}
            onStopSession={handleStopSession}
          />
          <div className="flex-1 min-h-0">
            <AreaChat
              eligibleSessions={eligibleSessions}
              selectedSessionId={effectiveSelectedSessionId}
              onSelectSession={handleSelectSession}
              messages={activeMessages}
              onSendMessage={handleSendMessage}
              currentUserId={currentUser?.id ?? null}
              chatError={chatError}
              totalActiveHosts={hostSessions.length}
            />
          </div>
        </div>

        {/* Map Tab */}
        <div className={`absolute inset-0 transition-opacity duration-300 ${activeTab === 'map' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}>
          <MapView
            currentUser={currentUser}
            hostSessions={hostSessions}
            eligibleSessionIds={eligibleSessionIds}
            onLocationSelect={handleLocationSelect}
            onLocationError={setLocationError}
            onSelectSession={handleSelectSessionFromMap}
            isActive={activeTab === 'map'}
          />
        </div>
      </main>

      {/* Bottom Navigation */}
      <nav className="w-full bg-gray-900 border-t border-white/10 p-2 pb-safe">
        <div className="flex justify-around items-center">
          <button
            onClick={() => setActiveTab('session')}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeTab === 'session' ? 'text-violet-400' : 'text-gray-400 hover:text-gray-200'}`}
          >
            <MessageSquare size={24} />
            <span className="text-xs font-medium">Session</span>
          </button>
          <button
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeTab === 'map' ? 'text-violet-400' : 'text-gray-400 hover:text-gray-200'}`}
          >
            <Map size={24} />
            <span className="text-xs font-medium">Map</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
