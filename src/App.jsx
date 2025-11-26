import React, { useState, useEffect } from 'react';
import MapView from './components/Map/MapView';
import SessionControls from './components/Session/SessionControls';
import AreaChat from './components/Chat/AreaChat';
import NotificationToast from './components/Notifications/NotificationToast';
import { mockBackend } from './services/mockBackend';
import { Radar } from 'lucide-react';

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [otherUsers, setOtherUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [notification, setNotification] = useState(null);
  const [userLocation, setUserLocation] = useState(null);

  useEffect(() => {
    // Subscribe to backend events
    mockBackend.on('sessionUpdated', (user) => {
      setCurrentUser(user);
    });

    mockBackend.on('usersUpdated', (users) => {
      // Filter out current user from the list if needed, though backend usually handles this
      setOtherUsers(users.filter(u => u.id !== currentUser?.id));
    });

    mockBackend.on('newMessage', (msg) => {
      setMessages(prev => [...prev, msg]);
    });

    mockBackend.on('userEnteredProximity', (user) => {
      setNotification(`User ${user.id.substr(0, 4)} is nearby!`);
      // Play sound if needed
    });

    return () => {
      mockBackend.removeAllListeners();
    };
  }, [currentUser]);

  const handleStartSession = (duration) => {
    if (userLocation) {
      mockBackend.startSession(userLocation, duration);
    } else {
      alert("Please enable location services or wait for location to be detected.");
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-black text-white overflow-hidden relative">
      <NotificationToast notification={notification} onClose={() => setNotification(null)} />

      {/* Header */}
      <header className="absolute top-0 left-0 w-full z-50 p-6 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-3 pointer-events-auto">
          <div className="p-2 bg-violet-600 rounded-lg shadow-lg shadow-violet-500/20">
            <Radar size={24} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Dance<span className="text-violet-400">Everywhere</span>
          </h1>
        </div>
      </header>

      <main className="flex h-screen pt-24 pb-6 px-6 gap-6">
        {/* Left Panel - Controls & Chat */}
        <div className="w-96 flex flex-col gap-6 z-10">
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

        {/* Right Panel - Map */}
        <div className="flex-1 relative z-0">
          <MapView
            currentUser={currentUser}
            otherUsers={otherUsers}
            onLocationSelect={setUserLocation}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
