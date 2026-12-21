const WebSocket = require('ws');
const crypto = require('crypto');

const wss = new WebSocket.Server({ port: 8080 });

// Simulation constants
const SIMULATION_INTERVAL = 2000; // Update every 2 seconds
const PROXIMITY_RADIUS = 500; // meters
const MOCK_USERS_COUNT = 5;
const MAX_MESSAGES = 100;

// State
const activeSessions = new Map(); // userId -> user object
const connections = new Map(); // userId -> ws connection
const proximityByUser = new Map(); // observerUserId -> Set<otherUserId>
let simulationInterval = null;
let messages = [];

console.log('WebSocket server started on port 8080');

wss.on('connection', (ws) => {
    console.log('Client connected');
    let currentUserId = null;

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            handleMessage(ws, data, () => currentUserId, (userId) => {
                currentUserId = userId;
            });
        } catch (e) {
            console.error('Failed to parse message:', e);
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
        if (currentUserId) {
            handleStopSession(currentUserId);
            currentUserId = null;
        }
    });
});

function handleMessage(ws, data, getUserId, setUserId) {
    const currentUserId = getUserId();

    switch (data.type) {
        case 'startSession': {
            if (currentUserId) {
                handleStopSession(currentUserId);
                setUserId(null);
            }
            const { userLocation, durationMinutes } = data.payload;
            const user = startSession(userLocation, durationMinutes);
            setUserId(user.id);
            connections.set(user.id, ws);
            ws.send(JSON.stringify({
                type: 'sessionUpdated',
                payload: { ...user, isCurrentUser: true }
            }));
            startSimulation(user);
            break;
        }

        case 'stopSession':
            if (currentUserId) {
                handleStopSession(currentUserId);
                setUserId(null);
            }
            break;

        case 'updateLocation':
            if (currentUserId && data.payload && data.payload.location) {
                updateLocation(currentUserId, data.payload.location);
            }
            break;

        case 'sendMessage':
            if (currentUserId && data.payload) {
                handleSendMessage(currentUserId, data.payload.text);
            }
            break;

        default:
            console.log('Unknown message type:', data.type);
    }
}

function startSession(userLocation, durationMinutes) {
    const endTime = new Date(Date.now() + durationMinutes * 60000);
    const user = {
        id: crypto.randomUUID(),
        location: userLocation,
        startTime: new Date(),
        endTime: endTime,
        isMock: false,
    };

    activeSessions.set(user.id, user);
    return user;
}

function hasActiveRealUsers() {
    for (const user of activeSessions.values()) {
        if (!user.isMock) return true;
    }
    return false;
}

function handleStopSession(userId) {
    activeSessions.delete(userId);
    proximityByUser.delete(userId);
    for (const nearbySet of proximityByUser.values()) {
        nearbySet.delete(userId);
    }

    // Notify and clean up the stopping client
    const ws = connections.get(userId);
    connections.delete(userId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'sessionUpdated', payload: null }));
        ws.send(JSON.stringify({ type: 'usersUpdated', payload: [] }));
    }

    if (!hasActiveRealUsers()) {
        stopSimulation();
    } else {
        broadcastUsers();
    }
}

function updateLocation(userId, location) {
    const user = activeSessions.get(userId);
    if (user) {
        user.location = location;
        checkProximity(user);
        connections.forEach((ws, otherUserId) => {
            if (otherUserId === userId) return;
            const otherUser = activeSessions.get(otherUserId);
            if (otherUser) checkProximity(otherUser);
        });
    }
}

function recordMessage(message) {
    messages.push(message);
    if (messages.length > MAX_MESSAGES) {
        messages.splice(0, messages.length - MAX_MESSAGES);
    }
}

function handleSendMessage(userId, text) {
    const user = activeSessions.get(userId);
    if (!user) return;

    const message = {
        id: Date.now().toString(),
        senderId: user.id,
        text,
        timestamp: new Date(),
        isMe: true
    };

    recordMessage(message);

    // Broadcast to the sender (and potentially others in range in a real app)
    const ws = connections.get(userId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'newMessage', payload: message }));
    }

    // Simulate random reply from mock users only
    const mockUsers = Array.from(activeSessions.values()).filter(u => u.isMock);
    if (Math.random() > 0.5 && mockUsers.length > 0) {
        setTimeout(() => {
            const activeMockUsers = Array.from(activeSessions.values()).filter(u => u.isMock);
            if (activeMockUsers.length > 0) {
                const randomUser = activeMockUsers[Math.floor(Math.random() * activeMockUsers.length)];
                receiveMockMessage(userId, randomUser, "Hey! I'm nearby too!");
            }
        }, 2000);
    }
}

function receiveMockMessage(targetUserId, senderUser, text) {
    const message = {
        id: Date.now().toString() + Math.random(),
        senderId: senderUser.id,
        senderName: `User ${senderUser.id.substr(0, 4)}`,
        text,
        timestamp: new Date(),
        isMe: false
    };
    recordMessage(message);

    const ws = connections.get(targetUserId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'newMessage', payload: message }));
    }
}

// --- Simulation Logic ---

function startSimulation(currentUser) {
    if (simulationInterval) {
        broadcastUsers();
        return;
    }

    generateMockUsers(currentUser);

    simulationInterval = setInterval(() => {
        moveMockUsers();
        // Check proximity for all connected real users
        connections.forEach((ws, userId) => {
            const user = activeSessions.get(userId);
            if (user) checkProximity(user);
        });
    }, SIMULATION_INTERVAL);
}

function stopSimulation() {
    if (simulationInterval) {
        clearInterval(simulationInterval);
        simulationInterval = null;
    }
    for (const [id, user] of activeSessions) {
        if (user.isMock) {
            activeSessions.delete(id);
        }
    }
    proximityByUser.clear();
    messages = [];
}

function generateMockUsers(currentUser) {
    const baseLat = currentUser.location.lat;
    const baseLng = currentUser.location.lng;

    for (let i = 0; i < MOCK_USERS_COUNT; i++) {
        const id = `user-${Math.random().toString(36).substr(2, 9)}`;
        const lat = baseLat + (Math.random() - 0.5) * 0.01;
        const lng = baseLng + (Math.random() - 0.5) * 0.01;

        activeSessions.set(id, {
            id,
            location: { lat, lng },
            startTime: new Date(Date.now() - Math.random() * 1000000),
            endTime: new Date(Date.now() + Math.random() * 1000000),
            isMock: true,
        });
    }
    broadcastUsers();
}

function moveMockUsers() {
    activeSessions.forEach((user) => {
        if (!user.isMock) return; // Don't move real users randomly

        user.location.lat += (Math.random() - 0.5) * 0.0005;
        user.location.lng += (Math.random() - 0.5) * 0.0005;
    });
    broadcastUsers();
}

function broadcastUsers() {
    const usersList = Array.from(activeSessions.values());
    connections.forEach((ws, userId) => {
        if (activeSessions.has(userId) && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'usersUpdated', payload: usersList }));
        }
    });
}

function checkProximity(currentUser) {
    let nearbySet = proximityByUser.get(currentUser.id);
    if (!nearbySet) {
        nearbySet = new Set();
        proximityByUser.set(currentUser.id, nearbySet);
    }

    for (const trackedId of nearbySet) {
        if (!activeSessions.has(trackedId)) {
            nearbySet.delete(trackedId);
        }
    }

    activeSessions.forEach((user) => {
        if (user.id === currentUser.id) return;

        const distance = getDistance(currentUser.location, user.location);

        if (distance <= PROXIMITY_RADIUS) {
            if (!nearbySet.has(user.id)) {
                nearbySet.add(user.id);
                // Notify current user
                const ws = connections.get(currentUser.id);
                if (ws && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'userEnteredProximity', payload: user }));
                }
            }
        } else {
            nearbySet.delete(user.id);
        }
    });
}

// Haversine formula
function getDistance(loc1, loc2) {
    const R = 6371e3;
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
