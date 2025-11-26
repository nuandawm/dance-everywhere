const WebSocket = require('ws');

const wss = new WebSocket.Server({ port: 8080 });

// Simulation constants
const SIMULATION_INTERVAL = 2000; // Update every 2 seconds
const PROXIMITY_RADIUS = 500; // meters
const MOCK_USERS_COUNT = 5;

// State
const activeSessions = new Map(); // userId -> user object
const connections = new Map(); // userId -> ws connection
let simulationInterval = null;
let messages = [];

console.log('WebSocket server started on port 8080');

wss.on('connection', (ws) => {
    console.log('Client connected');
    let currentUserId = null;

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            handleMessage(ws, data, (userId) => {
                currentUserId = userId;
                connections.set(userId, ws);
            });
        } catch (e) {
            console.error('Failed to parse message:', e);
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
        if (currentUserId) {
            handleStopSession(currentUserId);
            connections.delete(currentUserId);
        }
    });
});

function handleMessage(ws, data, setUserId) {
    switch (data.type) {
        case 'startSession':
            const { userLocation, durationMinutes } = data.payload;
            const user = startSession(userLocation, durationMinutes);
            setUserId(user.id);
            ws.send(JSON.stringify({ type: 'sessionUpdated', payload: user }));
            break;

        case 'stopSession':
            if (data.payload && data.payload.userId) {
                handleStopSession(data.payload.userId);
            }
            break;

        case 'updateLocation':
            if (data.payload && data.payload.userId) {
                updateLocation(data.payload.userId, data.payload.location);
            }
            break;

        case 'sendMessage':
            if (data.payload) {
                handleSendMessage(data.payload);
            }
            break;

        default:
            console.log('Unknown message type:', data.type);
    }
}

function startSession(userLocation, durationMinutes) {
    const endTime = new Date(Date.now() + durationMinutes * 60000);
    const user = {
        id: 'current-user', // In a real app, this would be a unique ID
        location: userLocation,
        startTime: new Date(),
        endTime: endTime,
        isCurrentUser: true,
    };

    activeSessions.set(user.id, user);
    startSimulation(user);
    return user;
}

function handleStopSession(userId) {
    activeSessions.delete(userId);
    stopSimulation();

    // Notify client
    const ws = connections.get(userId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'sessionUpdated', payload: null }));
        ws.send(JSON.stringify({ type: 'usersUpdated', payload: [] }));
    }
}

function updateLocation(userId, location) {
    const user = activeSessions.get(userId);
    if (user) {
        user.location = location;
        checkProximity(user);
    }
}

function handleSendMessage(payload) {
    const { text, userId } = payload;
    const user = activeSessions.get(userId);
    if (!user) return;

    const message = {
        id: Date.now().toString(),
        senderId: user.id,
        text,
        timestamp: new Date(),
        isMe: true
    };

    messages.push(message);

    // Broadcast to the sender (and potentially others in range in a real app)
    const ws = connections.get(userId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'newMessage', payload: message }));
    }

    // Simulate random reply
    if (Math.random() > 0.5 && activeSessions.size > 1) { // > 1 because current user is in activeSessions
        setTimeout(() => {
            // Find a random mock user (not the current user)
            const mockUsers = Array.from(activeSessions.values()).filter(u => u.id !== userId);
            if (mockUsers.length > 0) {
                const randomUser = mockUsers[Math.floor(Math.random() * mockUsers.length)];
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
    messages.push(message);

    const ws = connections.get(targetUserId);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'newMessage', payload: message }));
    }
}

// --- Simulation Logic ---

function startSimulation(currentUser) {
    if (simulationInterval) return;

    generateMockUsers(currentUser);

    simulationInterval = setInterval(() => {
        moveMockUsers();
        // Check proximity for all real users (in this case just the one connected)
        // In a real multi-user app, we'd iterate all connections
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
    // Clear mock users? Maybe keep them if other users were connected, but here it's 1 user.
    // For this port, we'll just clear everything when the session stops.
    // Actually, let's just remove mock users.
    for (const [id, user] of activeSessions) {
        if (id !== 'current-user') {
            activeSessions.delete(id);
        }
    }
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
        });
    }
    broadcastUsers();
}

function moveMockUsers() {
    activeSessions.forEach((user, id) => {
        if (id === 'current-user') return; // Don't move the real user randomly

        user.location.lat += (Math.random() - 0.5) * 0.0005;
        user.location.lng += (Math.random() - 0.5) * 0.0005;
    });
    broadcastUsers();
}

function broadcastUsers() {
    const usersList = Array.from(activeSessions.values());
    connections.forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'usersUpdated', payload: usersList }));
        }
    });
}

function checkProximity(currentUser) {
    activeSessions.forEach((user) => {
        if (user.id === currentUser.id) return;

        const distance = getDistance(currentUser.location, user.location);

        if (distance <= PROXIMITY_RADIUS) {
            if (!user.inProximity) {
                user.inProximity = true;
                // Notify current user
                const ws = connections.get(currentUser.id);
                if (ws && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'userEnteredProximity', payload: user }));
                }
            }
        } else {
            user.inProximity = false;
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
