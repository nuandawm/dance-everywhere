import React, { useState, useEffect, useRef } from 'react';
import MapView from './components/Map/MapView';
import SessionControls from './components/Session/SessionControls';
import AreaChat from './components/Chat/AreaChat';
import NotificationToast from './components/Notifications/NotificationToast';
import { mockBackend } from './services/mockBackend';
import { Radar, MessageSquare, Map } from 'lucide-react';

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [otherUsers, setOtherUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [notification, setNotification] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState(null);
  const currentUserIdRef = useRef(null);

  useEffect(() => {
    const handleSessionUpdated = (user) => {
      currentUserIdRef.current = user?.id ?? null;
      setCurrentUser(user);
      if (!user) {
        setOtherUsers([]);
      }
    };

    const handleUsersUpdated = (users) => {
      setOtherUsers(users.filter(u => u.id !== currentUserIdRef.current));
    };

    const handleNewMessage = (msg) => {
      setMessages(prev => [...prev, msg]);
    };

    const handleUserEnteredProximity = (user) => {
      setNotification(`User ${user.id.substr(0, 4)} is nearby!`);
      // Play sound if needed
    };

    mockBackend.on('sessionUpdated', handleSessionUpdated);
    mockBackend.on('usersUpdated', handleUsersUpdated);
    mockBackend.on('newMessage', handleNewMessage);
    mockBackend.on('userEnteredProximity', handleUserEnteredProximity);

    return () => {
      mockBackend.off('sessionUpdated', handleSessionUpdated);
      mockBackend.off('usersUpdated', handleUsersUpdated);
      mockBackend.off('newMessage', handleNewMessage);
      mockBackend.off('userEnteredProximity', handleUserEnteredProximity);
    };
  }, []);

  const handleStartSession = (duration) => {
    if (userLocation) {
      mockBackend.startSession(userLocation, duration);
    } else {
      alert(locationError || 'Waiting for location detection. Open the Map tab to check status or retry.');
    }
  };

  const handleStopSession = () => {
    mockBackend.stopSession();
    setMessages([]);
    setOtherUsers([]);
  };

  const handleSendMessage = (text) => {
    mockBackend.sendMessage(text);
  };

  const [activeTab, setActiveTab] = useState('session');

  return (
    <div className="h-dvh bg-gradient-to-br from-gray-900 via-gray-800 to-black text-white overflow-hidden relative flex flex-col">
      <NotificationToast notification={notification} onClose={() => setNotification(null)} />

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
      </header>

      <main className="flex-1 relative overflow-hidden">
        {/* Session & Chat Tab */}
        <div className={`absolute inset-0 flex flex-col p-4 gap-4 transition-opacity duration-300 ${activeTab === 'session' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}>
          <SessionControls
            isSessionActive={!!currentUser}
            onStartSession={handleStartSession}
            onStopSession={handleStopSession}
          />
          <div className="flex-1 min-h-0">
            <AreaChat
              messages={messages}
              onSendMessage={handleSendMessage}
              isVisible={!!currentUser}
            />
          </div>
        </div>

        {/* Map Tab */}
        <div className={`absolute inset-0 transition-opacity duration-300 ${activeTab === 'map' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}>
          <MapView
            currentUser={currentUser}
            otherUsers={otherUsers}
            onLocationSelect={setUserLocation}
            onLocationError={setLocationError}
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
