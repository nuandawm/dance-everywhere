import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import MapView from './components/Map/MapView';
import SessionControls from './components/Session/SessionControls';
import AreaChat from './components/Chat/AreaChat';
import NotificationToast from './components/Notifications/NotificationToast';
import { sessionService } from './services/sessionService';
import { AVATAR_PRESETS, MAX_NICKNAME_LENGTH } from './utils/guestProfile';
import { loadBlockedItems, saveBlockedItems, clearBlockedItems } from './utils/safetyStorage';
import { Radar, MessageSquare, Map, EyeOff, Radio, Wifi, WifiOff, Volume2, VolumeX, User, X, Flag, ShieldOff } from 'lucide-react';

const REPORT_REASONS = [
  'Harassment or unsafe behavior',
  'Spam or unwanted promotion',
  'Inappropriate content',
  'Impersonation or misleading spot',
  'Other',
];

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
  const [sessionError, setSessionError] = useState(null);
  const [notificationQueue, setNotificationQueue] = useState([]);
  const [soundEnabled, setSoundEnabled] = useState(loadSoundPreference);
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState(null);
  const [activeTab, setActiveTab] = useState('map');
  const [connectionStatus, setConnectionStatus] = useState(() => sessionService.getConnectionStatus());
  const [guestProfile, setGuestProfile] = useState(() => sessionService.getGuestProfile());
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [draftNickname, setDraftNickname] = useState('');
  const [draftAvatar, setDraftAvatar] = useState('');
  const [blockedItems, setBlockedItems] = useState(() => loadBlockedItems());
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');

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
      setSessionError(null);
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

    const handleSessionError = (error) => {
      setSessionError(error?.message || 'Unable to start session.');
    };

    const handleHostEnteredProximity = (host) => {
      // Host-to-Host proximity alerts only
      if (currentUserIdRef.current && host?.id) {
        const displayName = host.hostName || `Host ${host.id.slice(0, 4)}`;
        const avatarPrefix = host.hostAvatar ? `${host.hostAvatar} ` : '';
        const message = `${avatarPrefix}${displayName} is nearby!`;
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

    const handleGuestProfileUpdated = (profile) => {
      setGuestProfile(profile);
    };

    const handleReportSubmitted = () => {
      enqueueNotification('Report Received', 'Thank you for helping keep DanceEverywhere safe.');
    };

    sessionService.on('sessionUpdated', handleSessionUpdated);
    sessionService.on('hostsUpdated', handleHostsUpdated);
    sessionService.on('eligibleSessionsUpdated', handleEligibleSessionsUpdated);
    sessionService.on('sessionMessages', handleSessionMessages);
    sessionService.on('newMessage', handleNewMessage);
    sessionService.on('sessionChatError', handleSessionChatError);
    sessionService.on('sessionError', handleSessionError);
    sessionService.on('hostEnteredProximity', handleHostEnteredProximity);
    sessionService.on('connectionStatusChanged', handleConnectionStatusChanged);
    sessionService.on('guestProfileUpdated', handleGuestProfileUpdated);
    sessionService.on('reportSubmitted', handleReportSubmitted);

    return () => {
      sessionService.off('sessionUpdated', handleSessionUpdated);
      sessionService.off('hostsUpdated', handleHostsUpdated);
      sessionService.off('eligibleSessionsUpdated', handleEligibleSessionsUpdated);
      sessionService.off('sessionMessages', handleSessionMessages);
      sessionService.off('newMessage', handleNewMessage);
      sessionService.off('sessionChatError', handleSessionChatError);
      sessionService.off('sessionError', handleSessionError);
      sessionService.off('hostEnteredProximity', handleHostEnteredProximity);
      sessionService.off('connectionStatusChanged', handleConnectionStatusChanged);
      sessionService.off('guestProfileUpdated', handleGuestProfileUpdated);
      sessionService.off('reportSubmitted', handleReportSubmitted);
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

  const visibleHostSessions = useMemo(() => {
    const blockedSet = new Set(blockedItems.blockedSessionIds);
    return hostSessions.filter((host) => host.id === currentUser?.id || !blockedSet.has(host.id));
  }, [hostSessions, blockedItems.blockedSessionIds, currentUser?.id]);

  const eligibleSessions = useMemo(() => {
    const eligibleSet = new Set(eligibleSessionIds);
    return visibleHostSessions.filter((host) => eligibleSet.has(host.id));
  }, [visibleHostSessions, eligibleSessionIds]);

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
    const blockedSenders = new Set(blockedItems.blockedSenderIds);
    const msgs = messagesBySession[effectiveSelectedSessionId] || [];
    return msgs.filter((msg) => msg.isMe || !blockedSenders.has(msg.senderId));
  }, [messagesBySession, effectiveSelectedSessionId, blockedItems.blockedSenderIds]);

  const totalBlockedCount = blockedItems.blockedSessionIds.length + blockedItems.blockedSenderIds.length;

  const handleLocationSelect = useCallback((loc) => {
    setUserLocation(loc);
    sessionService.updateLocation(loc);
  }, []);

  const handleStartSession = (duration, rangeMeters, attributes) => {
    setSessionError(null);
    if (userLocation) {
      sessionService.startSession(userLocation, duration, rangeMeters, attributes);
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

  const handleOpenProfile = () => {
    setDraftNickname(guestProfile.nickname);
    setDraftAvatar(guestProfile.avatar);
    setIsProfileOpen(true);
  };

  const handleSaveProfile = (e) => {
    e.preventDefault();
    sessionService.updateGuestProfile({ nickname: draftNickname, avatar: draftAvatar });
    setIsProfileOpen(false);
  };

  const handleResetProfile = () => {
    sessionService.resetGuestProfile();
    setDraftNickname('');
    setDraftAvatar('');
    setIsProfileOpen(false);
  };

  const handleBlockSession = useCallback((sessionId) => {
    if (!sessionId || sessionId === currentUserIdRef.current) return;
    setBlockedItems((prev) => saveBlockedItems({
      ...prev,
      blockedSessionIds: [...prev.blockedSessionIds, sessionId],
    }));
    enqueueNotification('Session Blocked', 'This Host session is now hidden on this device.');
  }, [enqueueNotification]);

  const handleBlockSender = useCallback((senderId) => {
    if (!senderId) return;
    setBlockedItems((prev) => saveBlockedItems({
      ...prev,
      blockedSenderIds: [...prev.blockedSenderIds, senderId],
    }));
    enqueueNotification('Sender Blocked', 'Messages from this sender are now hidden on this device.');
  }, [enqueueNotification]);

  const handleClearBlocked = useCallback(() => {
    setBlockedItems(clearBlockedItems());
  }, []);

  const handleOpenReport = useCallback((target) => {
    setReportTarget(target);
    setReportReason(REPORT_REASONS[0]);
    setReportDetails('');
  }, []);

  const handleSubmitReport = (e) => {
    e.preventDefault();
    if (!reportTarget) return;
    sessionService.reportContent({
      targetType: reportTarget.targetType,
      targetId: reportTarget.targetId,
      sessionId: reportTarget.sessionId,
      reason: reportReason,
      details: reportDetails,
    });
    setReportTarget(null);
    setReportDetails('');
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

      {isProfileOpen && (
        <div className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-sm bg-gray-900 border border-white/15 rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Guest Profile</h2>
                <p className="text-xs text-white/50">Optional · stored on this device only (no login)</p>
              </div>
              <button
                type="button"
                aria-label="Close profile editor"
                onClick={() => setIsProfileOpen(false)}
                className="text-white/50 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label htmlFor="guest-nickname" className="block text-xs font-medium text-white/70 mb-1.5">
                Nickname (optional)
              </label>
              <input
                id="guest-nickname"
                type="text"
                maxLength={MAX_NICKNAME_LENGTH}
                value={draftNickname}
                onChange={(e) => setDraftNickname(e.target.value)}
                placeholder="Anonymous"
                className="w-full bg-black/30 text-white placeholder-white/30 rounded-xl py-2.5 px-3 text-sm border border-white/10 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-white/70 mb-2">Avatar (optional)</span>
              <div className="grid grid-cols-5 gap-2">
                <button
                  type="button"
                  onClick={() => setDraftAvatar('')}
                  className={`py-2 rounded-xl text-xs font-medium border transition-colors ${
                    draftAvatar === ''
                      ? 'bg-violet-600/30 text-white border-violet-400'
                      : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10'
                  }`}
                >
                  None
                </button>
                {AVATAR_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setDraftAvatar(emoji)}
                    className={`py-1.5 rounded-xl text-lg border transition-colors ${
                      draftAvatar === emoji
                        ? 'bg-violet-600/30 border-violet-400'
                        : 'bg-white/5 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={handleResetProfile}
                className="px-3 py-2 rounded-xl text-xs font-medium text-white/70 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
              >
                Reset to Anonymous
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-sm bg-gray-900 border border-white/15 rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flag size={16} className="text-amber-300" />
                <h2 className="text-base font-bold text-white">
                  Report {reportTarget.targetType === 'message' ? 'Message' : 'Host Session'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close report dialog"
                onClick={() => setReportTarget(null)}
                className="text-white/50 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {reportTarget.label && (
              <p className="text-xs text-white/60 bg-white/5 rounded-xl px-3 py-2 border border-white/10 truncate">
                {reportTarget.label}
              </p>
            )}

            <div>
              <label htmlFor="report-reason" className="block text-xs font-medium text-white/70 mb-1.5">
                Reason
              </label>
              <select
                id="report-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full bg-black/40 text-white text-sm rounded-xl px-3 py-2.5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
              >
                {REPORT_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-details" className="block text-xs font-medium text-white/70 mb-1.5">
                Details (optional)
              </label>
              <textarea
                id="report-details"
                rows={3}
                maxLength={300}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Add any helpful context..."
                className="w-full bg-black/30 text-white placeholder-white/30 rounded-xl px-3 py-2 text-xs border border-white/10 focus:outline-none focus:ring-2 focus:ring-violet-500/50 resize-none"
              />
            </div>

            <p className="text-[11px] text-white/40">
              Your location is never included with reports.
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-3 py-2 rounded-xl text-xs font-medium text-white/70 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Header */}
      <header className="w-full shrink-0 z-50 px-3 py-2.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 bg-gray-900/50 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <div className="p-1.5 sm:p-2 bg-violet-600 rounded-lg shadow-lg shadow-violet-500/20 shrink-0">
            <Radar className="w-4 h-4 sm:w-6 sm:h-6 text-white" />
          </div>
          <h1 className="text-[15px] sm:text-xl font-bold tracking-tight whitespace-nowrap">
            Dance<span className="text-violet-400">Everywhere</span>
          </h1>
        </div>

        <div className="flex items-center justify-end gap-1 sm:gap-2 flex-wrap min-w-0 ml-auto">
          {totalBlockedCount > 0 && (
            <button
              type="button"
              onClick={handleClearBlocked}
              title="Clear blocked sessions and senders on this device"
              aria-label={`Clear ${totalBlockedCount} blocked items`}
              className="h-7 px-2 sm:h-auto sm:px-2.5 sm:py-1 rounded-full bg-white/5 hover:bg-white/10 text-white/70 border border-white/15 text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors"
            >
              <ShieldOff size={12} className="shrink-0" />
              <span className="sm:hidden">{totalBlockedCount}</span>
              <span className="hidden sm:inline">Blocked ({totalBlockedCount}) · Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenProfile}
            title="Edit optional guest nickname & avatar"
            aria-label="Edit guest profile"
            className="h-7 w-7 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1 rounded-full bg-white/5 hover:bg-white/10 text-white/80 border border-white/10 text-[11px] font-medium flex items-center justify-center sm:justify-start gap-1.5 sm:max-w-[120px] shrink-0 transition-colors"
          >
            {guestProfile.avatar ? (
              <span aria-hidden="true">{guestProfile.avatar}</span>
            ) : (
              <User size={12} className="shrink-0" />
            )}
            <span className="truncate hidden sm:inline">
              {guestProfile.nickname || 'Guest'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? 'Mute Host proximity alerts' : 'Enable Host proximity alert sound'}
            aria-label={soundEnabled ? 'Mute Host proximity alerts' : 'Enable Host proximity alert sound'}
            className={`h-7 w-7 sm:h-auto sm:w-auto sm:p-1.5 rounded-full border text-xs flex items-center justify-center shrink-0 transition-colors ${
              soundEnabled
                ? 'bg-violet-500/20 text-violet-200 border-violet-400/40'
                : 'bg-white/5 text-white/50 border-white/10 hover:text-white/80'
            }`}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          {connectionStatus === 'connected' ? (
            <span
              className="h-7 w-7 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-400/20 text-[11px] font-medium flex items-center justify-center gap-1.5 shrink-0"
              title="Connected to server"
              aria-label="Connected to server"
            >
              <Wifi size={12} />
              <span className="hidden sm:inline">Online</span>
            </span>
          ) : connectionStatus === 'connecting' || connectionStatus === 'reconnecting' ? (
            <span
              className="h-7 w-7 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30 text-[11px] font-medium flex items-center justify-center gap-1.5 animate-pulse shrink-0"
              title="Reconnecting to server"
              aria-label="Reconnecting to server"
            >
              <WifiOff size={12} />
              <span className="hidden sm:inline">Reconnecting…</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => sessionService.reconnect()}
              className="h-7 px-2 sm:h-auto sm:px-2.5 sm:py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-200 border border-red-400/30 text-[11px] font-medium flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors"
              title="Disconnected — click to retry"
              aria-label="Offline — click to retry"
            >
              <WifiOff size={12} className="shrink-0" />
              <span className="sm:hidden">Retry</span>
              <span className="hidden sm:inline">Offline · Retry</span>
            </button>
          )}

          {currentUser ? (
            <span className="h-7 px-2 sm:h-auto sm:px-3 sm:py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30 text-[11px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5 shrink-0">
              <Radio size={12} className="text-amber-300 animate-pulse shrink-0" />
              <span className="hidden sm:inline">Hosting · Discoverable</span>
              <span className="sm:hidden">Hosting</span>
            </span>
          ) : (
            <span className="h-7 px-2 sm:h-auto sm:px-3 sm:py-1 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 text-[11px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5 shrink-0">
              <EyeOff size={12} className="shrink-0" />
              <span className="hidden sm:inline">Visitor · Private</span>
              <span className="sm:hidden">Private</span>
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 min-h-0 relative overflow-hidden">
        {/* Map Tab */}
        <div
          data-testid="map-tab-panel"
          className={`absolute inset-0 transition-opacity duration-300 ${activeTab === 'map' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}
        >
          <MapView
            currentUser={currentUser}
            hostSessions={visibleHostSessions}
            eligibleSessionIds={eligibleSessionIds}
            onLocationSelect={handleLocationSelect}
            onLocationError={setLocationError}
            onSelectSession={handleSelectSessionFromMap}
            onBlockSession={handleBlockSession}
            onReport={handleOpenReport}
            isActive={activeTab === 'map'}
          />
        </div>

        {/* Session & Chat Tab */}
        <div
          data-testid="session-tab-panel"
          className={`absolute inset-0 flex flex-col p-3 sm:p-4 gap-3 sm:gap-4 overflow-y-auto overscroll-contain custom-scrollbar transition-opacity duration-300 ${activeTab === 'session' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}
        >
          <div className="shrink-0">
            <SessionControls
              currentUser={currentUser}
              onStartSession={handleStartSession}
              onExtendSession={(minutes) => sessionService.extendSession(minutes)}
              onStopSession={handleStopSession}
              sessionError={sessionError}
              onDismissSessionError={() => setSessionError(null)}
            />
          </div>
          <div className="flex-1 min-h-[280px] flex flex-col">
            <AreaChat
              eligibleSessions={eligibleSessions}
              selectedSessionId={effectiveSelectedSessionId}
              onSelectSession={handleSelectSession}
              messages={activeMessages}
              onSendMessage={handleSendMessage}
              currentUserId={currentUser?.id ?? null}
              chatError={chatError}
              totalActiveHosts={visibleHostSessions.length}
              onBlockSession={handleBlockSession}
              onBlockSender={handleBlockSender}
              onReport={handleOpenReport}
            />
          </div>
        </div>
      </main>

      {/* Bottom Navigation */}
      <nav className="w-full shrink-0 relative z-20 bg-gray-900 border-t border-white/10 p-2 pb-safe">
        <div className="flex justify-around items-center">
          <button
            type="button"
            aria-current={activeTab === 'map' ? 'page' : undefined}
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeTab === 'map' ? 'text-violet-400' : 'text-gray-400 hover:text-gray-200'}`}
          >
            <Map size={24} />
            <span className="text-xs font-medium">Map</span>
          </button>
          <button
            type="button"
            aria-current={activeTab === 'session' ? 'page' : undefined}
            onClick={() => setActiveTab('session')}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeTab === 'session' ? 'text-violet-400' : 'text-gray-400 hover:text-gray-200'}`}
          >
            <MessageSquare size={24} />
            <span className="text-xs font-medium">Session</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
