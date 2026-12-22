const http = require('http');
const WebSocket = require('ws');
const crypto = require('crypto');
const {
    DEFAULT_MAX_DISTANCE_KM,
    extractClientIp,
    createGeoIpLookup,
    evaluateLocationPlausibility,
} = require('./geoIp');

// Configuration
const PORT = Number(process.env.PORT) || 8080;
const ENABLE_MOCK_USERS = process.env.ENABLE_MOCK_USERS === 'true';
const GEOIP_CITY_DB_PATH = process.env.GEOIP_CITY_DB_PATH || '';
const GEOIP_ASN_DB_PATH = process.env.GEOIP_ASN_DB_PATH || '';
const RAW_GEOIP_MAX_DISTANCE_KM = Number(process.env.GEOIP_MAX_DISTANCE_KM);
const GEOIP_MAX_DISTANCE_KM = Number.isFinite(RAW_GEOIP_MAX_DISTANCE_KM) && RAW_GEOIP_MAX_DISTANCE_KM > 0
    ? RAW_GEOIP_MAX_DISTANCE_KM
    : DEFAULT_MAX_DISTANCE_KM;
const GEOIP_TRUST_PROXY = process.env.GEOIP_TRUST_PROXY !== 'false';
const GEOIP_ENFORCE_UPDATE_LOCATION = process.env.GEOIP_ENFORCE_UPDATE_LOCATION !== 'false';
const GEOIP_BLOCK_HOSTING_ASN = process.env.GEOIP_BLOCK_HOSTING_ASN !== 'false';
// Cloud reverse proxies (e.g., Render) drop idle WebSocket connections after ~60-100s.
// A 30s ping/pong heartbeat keeps active connections open and cleans up dropped clients.
const HEARTBEAT_INTERVAL_MS = 30000;
const SIMULATION_INTERVAL = 2000; // ms
const MOCK_HOSTS_COUNT = 5;

const DEFAULT_RANGE_METERS = 500;
const MIN_RANGE_METERS = 50;
const MAX_RANGE_METERS = 2000;

const DEFAULT_DURATION_MINUTES = 30;
const MIN_DURATION_MINUTES = 15;
const MAX_DURATION_MINUTES = 240;

const MAX_MESSAGES_PER_SESSION = 100;
const MAX_MESSAGE_LENGTH = 500;
const MAX_MODERATION_REPORTS = 200;
const MAX_REPORT_REASON_LENGTH = 60;
const MAX_REPORT_DETAILS_LENGTH = 300;
const MAX_FUZZ_OFFSET_METERS = 180;
const MIN_FUZZ_OFFSET_METERS = 80;
const MAX_NICKNAME_LENGTH = 24;
const MAX_AVATAR_LENGTH = 8;
const MAX_DANCE_STYLES = 3;
const MAX_STYLE_LENGTH = 24;
const MAX_SPOT_NOTE_LENGTH = 120;
const ALLOWED_SKILL_LEVELS = new Set(['all', 'beginner', 'intermediate', 'advanced']);
const MOCK_DANCE_PRESETS = [
    { danceStyles: ['Salsa', 'Bachata'], skillLevel: 'all', spotNote: 'By the main fountain — bring comfortable shoes!' },
    { danceStyles: ['Hip-Hop', 'Freestyle'], skillLevel: 'intermediate', spotNote: 'Open cypher near the south steps.' },
    { danceStyles: ['Breaking'], skillLevel: 'advanced', spotNote: 'Smooth plaza floor, speaker on!' },
    { danceStyles: ['Swing'], skillLevel: 'beginner', spotNote: 'Friendly social warm-up, everyone welcome.' },
    { danceStyles: ['House', 'Contemporary'], skillLevel: 'all', spotNote: 'Sunset flow session by the park lawn.' },
];

function createServer({
    port = PORT,
    enableMockUsers = ENABLE_MOCK_USERS,
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
    geoIpCityDbPath = GEOIP_CITY_DB_PATH,
    geoIpAsnDbPath = GEOIP_ASN_DB_PATH,
    geoIpMaxDistanceKm = GEOIP_MAX_DISTANCE_KM,
    geoIpTrustProxy = GEOIP_TRUST_PROXY,
    geoIpEnforceUpdateLocation = GEOIP_ENFORCE_UPDATE_LOCATION,
    geoIpBlockHostingAsn = GEOIP_BLOCK_HOSTING_ASN,
    geoIpLookup = null,
    logger = console,
} = {}) {
const resolvedGeoIp = typeof geoIpLookup === 'function'
    ? { enabled: true, lookup: geoIpLookup }
    : createGeoIpLookup({ cityDbPath: geoIpCityDbPath, asnDbPath: geoIpAsnDbPath, logger });
// Strictly isolated in-memory state:
// 1. Public Host sessions ONLY (safe to broadcast via hostsUpdated)
const hostSessions = new Map(); // sessionId -> { id, location: { lat, lng }, rangeMeters, startTime, endTime, isMock }
const hostExpirationTimers = new Map(); // sessionId -> Timeout

// 2. Private per-connection state (NEVER broadcast, persisted, or logged)
// clientId -> { id, ws, role: 'visitor' | 'host', hostSessionId, transientLocation, eligibleSessionIds }
const clientConnections = new Map();

// 3. Per-Host session chat history (bounded and deleted when the Host session ends)
const sessionMessages = new Map(); // hostSessionId -> Array<Message>

// 4. Host-to-Host proximity tracking ONLY (Visitors are never tracked here)
const hostProximityByHost = new Map(); // observerHostSessionId -> Set<otherHostSessionId>

// 5. Bounded in-memory moderation reports (NEVER stores reporter or Visitor coordinates)
const moderationReports = [];

let simulationInterval = null;
const mockReplyTimers = new Set();

// Standalone WebSocket.Server({ port }) replies with 426 Upgrade Required to plain HTTP
// requests, which causes Render (and other PaaS) HTTP health checks to fail. Wrapping an
// explicit http.Server lets us answer GET/HEAD / and /health with 200 OK while upgrading
// WebSocket connections on the same port.
const httpServer = http.createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/' || pathname === '/health')) {
        // Intentionally return no user/session counts or location data to preserve
        // DanceEverywhere's privacy invariants, and skip logging to keep logs clean.
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ status: 'ok' }));
        return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
});

// Attach WebSocket.Server BEFORE calling httpServer.listen() so wss forwards the
// 'listening' event (used by tests waiting on server.wss.once('listening', ...)).
const wss = new WebSocket.Server({ server: httpServer });
const actualPort = () => {
    const addr = httpServer.address();
    return addr && typeof addr === 'object' ? addr.port : port;
};

httpServer.listen(port, () => {
    logger.log(`WebSocket server started on port ${actualPort()} (mock hosts: ${enableMockUsers ? 'enabled' : 'disabled'})`);
});

wss.on('connection', (ws, req) => {
    // Track liveness for the ping/pong heartbeat so half-open/dropped connections are cleaned up.
    ws.isAlive = true;
    ws.on('pong', () => {
        ws.isAlive = true;
    });

    // Resolve coarse IP geolocation transiently in memory; discard raw IP immediately.
    const clientIp = extractClientIp(req, { trustProxy: geoIpTrustProxy });
    const transientIpGeo = resolvedGeoIp.enabled ? resolvedGeoIp.lookup(clientIp) : null;

    const client = {
        id: crypto.randomUUID(),
        ws,
        role: 'visitor',
        hostSessionId: null,
        transientLocation: null,
        transientIpGeo,
        eligibleSessionIds: new Set(),
        profile: { nickname: '', avatar: '' },
    };

    clientConnections.set(client.id, client);
    logger.log('Client connected');

    // Immediately sync public Host sessions and empty eligibility list
    sendJson(ws, 'hostsUpdated', getPublicHostsList());
    sendJson(ws, 'eligibleSessionsUpdated', []);

    ws.on('message', (rawMessage) => {
        try {
            const data = JSON.parse(rawMessage);
            if (data && typeof data.type === 'string') {
                handleMessage(client, data);
            }
        } catch (err) {
            logger.error('Failed to parse incoming WebSocket message:', err.message);
        }
    });

    ws.on('close', () => {
        logger.log('Client disconnected');
        if (client.hostSessionId) {
            stopHostSession(client, { notifyClient: false });
        }
        client.transientLocation = null;
        client.transientIpGeo = null;
        client.eligibleSessionIds.clear();
        clientConnections.delete(client.id);

        if (clientConnections.size === 0) {
            stopSimulation();
        }
    });
});

// Cloud proxies (e.g., Render) terminate idle WebSocket connections after ~60-100s.
// Periodic ping/pong frames keep active sessions alive and terminate unresponsive sockets
// so abandoned Host sessions don't linger on the map.
let heartbeatInterval = null;
if (heartbeatIntervalMs > 0) {
    heartbeatInterval = setInterval(() => {
        for (const ws of wss.clients) {
            if (ws.isAlive === false) {
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            try {
                ws.ping();
            } catch {
                // Ignore ping errors on closing sockets
            }
        }
    }, heartbeatIntervalMs);
    if (heartbeatInterval.unref) {
        heartbeatInterval.unref();
    }
}

function handleMessage(client, data) {
    const payload = data.payload || {};

    switch (data.type) {
        case 'startSession': {
            handleStartSession(client, payload);
            break;
        }

        case 'stopSession': {
            if (client.hostSessionId) {
                stopHostSession(client, { notifyClient: true });
            }
            break;
        }

        case 'extendSession': {
            handleExtendSession(client, payload);
            break;
        }

        case 'updateLocation': {
            handleUpdateLocation(client, payload);
            break;
        }

        case 'updateProfile': {
            handleUpdateProfile(client, payload);
            break;
        }

        case 'getSessionMessages': {
            handleGetSessionMessages(client, payload);
            break;
        }

        case 'sendMessage': {
            handleSendMessage(client, payload);
            break;
        }

        case 'reportContent': {
            handleReportContent(client, payload);
            break;
        }

        default:
            logger.log('Unknown message type:', data.type);
    }
}

// --- Session & Location Handlers ---

function handleStartSession(client, payload) {
    const {
        userLocation,
        durationMinutes,
        rangeMeters,
        endTime,
        profile,
        danceStyles,
        skillLevel,
        spotNote,
        isApproximateLocation,
    } = payload;
    if (!isValidLocation(userLocation)) {
        return;
    }

    const plausibility = evaluateLocationPlausibility(userLocation, client.transientIpGeo, {
        maxDistanceKm: geoIpMaxDistanceKm,
        blockHostingAsn: geoIpBlockHostingAsn,
        getDistanceMeters: getDistance,
    });
    if (!plausibility.allowed) {
        sendJson(client.ws, 'sessionError', {
            code: plausibility.code,
            message: plausibility.message,
        });
        return;
    }

    if (profile !== undefined) {
        client.profile = sanitizeProfile(profile);
    }

    if (client.hostSessionId) {
        stopHostSession(client, { notifyClient: false });
    }

    const clampedDuration = clampDuration(durationMinutes);
    const clampedRange = clampRange(rangeMeters);
    const sanitizedAttributes = sanitizeSessionAttributes({ danceStyles, skillLevel, spotNote });
    const useApproximate = Boolean(isApproximateLocation);
    const fuzzOffsetMeters = Math.min(MAX_FUZZ_OFFSET_METERS, Math.round(clampedRange * 0.4));
    const minFuzzMeters = Math.min(MIN_FUZZ_OFFSET_METERS, fuzzOffsetMeters);
    const publicLocation = useApproximate
        ? fuzzLocation(userLocation, fuzzOffsetMeters, minFuzzMeters)
        : { lat: userLocation.lat, lng: userLocation.lng };

    const now = Date.now();
    let remainingMs = clampedDuration * 60000;

    // Allow session recovery to preserve the original remaining endTime
    if (endTime != null) {
        const parsedEndMs = new Date(endTime).getTime();
        if (Number.isFinite(parsedEndMs) && parsedEndMs > now + 5000) {
            remainingMs = Math.min(MAX_DURATION_MINUTES * 60000, Math.max(5000, parsedEndMs - now));
        }
    }

    const sessionId = crypto.randomUUID();
    const session = {
        id: sessionId,
        hostName: client.profile.nickname || `Host ${sessionId.slice(0, 4)}`,
        hostAvatar: client.profile.avatar || '',
        danceStyles: sanitizedAttributes.danceStyles,
        skillLevel: sanitizedAttributes.skillLevel,
        spotNote: sanitizedAttributes.spotNote,
        location: publicLocation,
        isApproximateLocation: useApproximate,
        fuzzOffsetMeters: useApproximate ? fuzzOffsetMeters : 0,
        rangeMeters: clampedRange,
        startTime: new Date(now),
        endTime: new Date(now + remainingMs),
        isMock: false,
    };

    hostSessions.set(session.id, session);
    sessionMessages.set(session.id, []);

    const expirationTimer = setTimeout(() => {
        if (client.hostSessionId === session.id) {
            stopHostSession(client, { notifyClient: true });
        }
    }, remainingMs);
    if (expirationTimer.unref) {
        expirationTimer.unref();
    }
    hostExpirationTimers.set(session.id, expirationTimer);

    client.role = 'host';
    client.hostSessionId = session.id;
    client.transientLocation = { lat: userLocation.lat, lng: userLocation.lng };

    sendJson(client.ws, 'sessionUpdated', {
        ...serializePublicHost(session),
        isCurrentUser: true,
    });

    if (enableMockUsers) {
        ensureSimulationStarted(session.location);
    }

    broadcastHosts();
    updateAllClientsEligibility();
    checkAllHostToHostProximity();
}

function stopHostSession(client, { notifyClient = true } = {}) {
    const sessionId = client.hostSessionId;
    if (!sessionId) return;

    const timer = hostExpirationTimers.get(sessionId);
    if (timer) {
        clearTimeout(timer);
        hostExpirationTimers.delete(sessionId);
    }

    hostSessions.delete(sessionId);
    sessionMessages.delete(sessionId);
    hostProximityByHost.delete(sessionId);
    for (const nearbySet of hostProximityByHost.values()) {
        nearbySet.delete(sessionId);
    }

    client.role = 'visitor';
    client.hostSessionId = null;

    if (notifyClient) {
        sendJson(client.ws, 'sessionUpdated', null);
    }

    // Keep the stopping user synced as a Visitor who can still see remaining Hosts
    broadcastHosts();
    updateAllClientsEligibility();
}

function handleExtendSession(client, payload) {
    if (client.role !== 'host' || !client.hostSessionId) return;
    const session = hostSessions.get(client.hostSessionId);
    if (!session) return;

    const rawAdd = Number(payload?.additionalMinutes);
    const additionalMinutes = Number.isFinite(rawAdd)
        ? Math.min(120, Math.max(5, Math.round(rawAdd)))
        : 15;

    const now = Date.now();
    const maxEndMs = now + MAX_DURATION_MINUTES * 60000;
    const currentEndMs = session.endTime instanceof Date ? session.endTime.getTime() : new Date(session.endTime).getTime();
    const baseMs = Math.max(now, currentEndMs);
    const newEndMs = Math.min(maxEndMs, baseMs + additionalMinutes * 60000);

    session.endTime = new Date(newEndMs);

    const existingTimer = hostExpirationTimers.get(session.id);
    if (existingTimer) {
        clearTimeout(existingTimer);
    }

    const remainingMs = Math.max(1000, newEndMs - now);
    const expirationTimer = setTimeout(() => {
        if (client.hostSessionId === session.id) {
            stopHostSession(client, { notifyClient: true });
        }
    }, remainingMs);
    if (expirationTimer.unref) {
        expirationTimer.unref();
    }
    hostExpirationTimers.set(session.id, expirationTimer);

    sendJson(client.ws, 'sessionUpdated', {
        ...serializePublicHost(session),
        isCurrentUser: true,
    });
    broadcastHosts();
}

function handleUpdateLocation(client, payload) {
    const { location } = payload;
    if (!isValidLocation(location)) {
        return;
    }

    if (geoIpEnforceUpdateLocation) {
        const plausibility = evaluateLocationPlausibility(location, client.transientIpGeo, {
            maxDistanceKm: geoIpMaxDistanceKm,
            blockHostingAsn: geoIpBlockHostingAsn,
            getDistanceMeters: getDistance,
        });
        if (!plausibility.allowed) {
            if (client.role === 'host') {
                sendJson(client.ws, 'sessionError', {
                    code: plausibility.code,
                    message: plausibility.message,
                });
            }
            return;
        }
    }

    // Strictly transient in memory — never logged, persisted, or broadcast for Visitors
    client.transientLocation = { lat: location.lat, lng: location.lng };

    if (enableMockUsers) {
        ensureSimulationStarted(location);
    }

    if (client.role === 'host' && client.hostSessionId && hostSessions.has(client.hostSessionId)) {
        const hostSession = hostSessions.get(client.hostSessionId);
        if (hostSession.isApproximateLocation) {
            const threshold = hostSession.fuzzOffsetMeters || MIN_FUZZ_OFFSET_METERS;
            if (getDistance(location, hostSession.location) > threshold) {
                const minFuzz = Math.min(MIN_FUZZ_OFFSET_METERS, threshold);
                hostSession.location = fuzzLocation(location, threshold, minFuzz);
            }
        } else {
            hostSession.location = { lat: location.lat, lng: location.lng };
        }

        sendJson(client.ws, 'sessionUpdated', {
            ...serializePublicHost(hostSession),
            isCurrentUser: true,
        });

        broadcastHosts();
        updateAllClientsEligibility();
        checkAllHostToHostProximity();
    } else {
        // Visitor: ONLY recompute and notify this Visitor's own eligibility.
        // Emit ZERO broadcasts, alerts, or counts to any Host or other client.
        updateClientEligibility(client, true);
    }
}

function handleUpdateProfile(client, payload) {
    client.profile = sanitizeProfile(payload?.profile ?? payload);

    // Visitors remain strictly non-discoverable: emit ZERO broadcasts when a Visitor updates profile
    if (client.role === 'host' && client.hostSessionId && hostSessions.has(client.hostSessionId)) {
        const hostSession = hostSessions.get(client.hostSessionId);
        hostSession.hostName = client.profile.nickname || `Host ${hostSession.id.slice(0, 4)}`;
        hostSession.hostAvatar = client.profile.avatar || '';

        sendJson(client.ws, 'sessionUpdated', {
            ...serializePublicHost(hostSession),
            isCurrentUser: true,
        });
        broadcastHosts();
    }
}

// --- Range-Gated Session Chat Handlers ---

function handleGetSessionMessages(client, payload) {
    const { sessionId } = payload;
    if (!sessionId || !hostSessions.has(sessionId) || !isClientEligibleForSession(client, sessionId)) {
        sendJson(client.ws, 'sessionChatError', {
            sessionId: sessionId || null,
            code: 'OUT_OF_RANGE',
            message: 'You must be inside this session area to read or send messages.',
        });
        return;
    }

    const history = sessionMessages.get(sessionId) || [];
    const serialized = history.map((msg) => ({
        ...msg,
        isMe: msg.senderId === client.id,
    }));

    sendJson(client.ws, 'sessionMessages', {
        sessionId,
        messages: serialized,
    });
}

function handleSendMessage(client, payload) {
    const { sessionId, text, profile } = payload;
    if (typeof text !== 'string') return;

    if (profile !== undefined) {
        client.profile = sanitizeProfile(profile);
    }

    const trimmedText = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!trimmedText) return;

    if (!sessionId || !hostSessions.has(sessionId) || !isClientEligibleForSession(client, sessionId)) {
        sendJson(client.ws, 'sessionChatError', {
            sessionId: sessionId || null,
            code: 'OUT_OF_RANGE',
            message: 'You must be inside this session area to read or send messages.',
        });
        return;
    }

    const isHostSender = client.hostSessionId === sessionId;
    const defaultName = isHostSender ? `Host ${sessionId.slice(0, 4)}` : `Visitor ${client.id.slice(0, 4)}`;
    const message = {
        id: crypto.randomUUID(),
        sessionId,
        senderId: client.id,
        senderName: client.profile.nickname || defaultName,
        senderAvatar: client.profile.avatar || '',
        isHostSender,
        text: trimmedText,
        timestamp: new Date().toISOString(),
    };

    recordSessionMessage(sessionId, message);
    deliverMessageToEligibleClients(sessionId, message);

    const targetHost = hostSessions.get(sessionId);
    if (targetHost && targetHost.isMock) {
        scheduleMockHostReply(sessionId);
    }
}

function handleReportContent(client, payload) {
    const targetType = payload?.targetType === 'message' ? 'message' : payload?.targetType === 'session' ? 'session' : null;
    const targetId = typeof payload?.targetId === 'string' ? payload.targetId.trim().slice(0, 64) : '';
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim().slice(0, 64) : '';
    if (!targetType || !targetId) return;

    const reason = typeof payload?.reason === 'string' && payload.reason.trim()
        ? payload.reason.trim().slice(0, MAX_REPORT_REASON_LENGTH)
        : 'Other';
    const details = typeof payload?.details === 'string'
        ? payload.details.trim().slice(0, MAX_REPORT_DETAILS_LENGTH)
        : '';

    // Strictly omit any reporter or Visitor location metadata
    const report = {
        id: crypto.randomUUID(),
        targetType,
        targetId,
        sessionId: sessionId || null,
        reason,
        details,
        createdAt: new Date().toISOString(),
    };

    moderationReports.push(report);
    if (moderationReports.length > MAX_MODERATION_REPORTS) {
        moderationReports.splice(0, moderationReports.length - MAX_MODERATION_REPORTS);
    }

    sendJson(client.ws, 'reportSubmitted', {
        id: report.id,
        targetType: report.targetType,
        targetId: report.targetId,
    });
}

function recordSessionMessage(sessionId, message) {
    let history = sessionMessages.get(sessionId);
    if (!history) {
        history = [];
        sessionMessages.set(sessionId, history);
    }
    history.push(message);
    if (history.length > MAX_MESSAGES_PER_SESSION) {
        history.splice(0, history.length - MAX_MESSAGES_PER_SESSION);
    }
}

function deliverMessageToEligibleClients(sessionId, message) {
    for (const recipient of clientConnections.values()) {
        if (!isClientEligibleForSession(recipient, sessionId)) continue;
        sendJson(recipient.ws, 'newMessage', {
            ...message,
            isMe: recipient.id === message.senderId,
        });
    }
}

// --- Eligibility, Broadcast & Host-to-Host Proximity ---

function isClientEligibleForSession(client, sessionId) {
    const session = hostSessions.get(sessionId);
    if (!session) return false;
    if (client.hostSessionId === sessionId) return true;
    if (!client.transientLocation) return false;
    return getDistance(client.transientLocation, session.location) <= session.rangeMeters;
}

function updateClientEligibility(client, forceSend = false) {
    const nextEligible = new Set();
    for (const sessionId of hostSessions.keys()) {
        if (isClientEligibleForSession(client, sessionId)) {
            nextEligible.add(sessionId);
        }
    }

    const changed = !areSetsEqual(client.eligibleSessionIds, nextEligible);
    if (changed || forceSend) {
        client.eligibleSessionIds = nextEligible;
        sendJson(client.ws, 'eligibleSessionsUpdated', Array.from(nextEligible));
    }
}

function updateAllClientsEligibility() {
    for (const client of clientConnections.values()) {
        updateClientEligibility(client, false);
    }
}

function getPublicHostsList() {
    return Array.from(hostSessions.values()).map(serializePublicHost);
}

function broadcastHosts() {
    const hostsList = getPublicHostsList();
    for (const client of clientConnections.values()) {
        sendJson(client.ws, 'hostsUpdated', hostsList);
    }
}

function checkAllHostToHostProximity() {
    for (const observerClient of clientConnections.values()) {
        if (observerClient.role !== 'host' || !observerClient.hostSessionId) continue;

        const observerSession = hostSessions.get(observerClient.hostSessionId);
        if (!observerSession) continue;

        let nearbyHosts = hostProximityByHost.get(observerSession.id);
        if (!nearbyHosts) {
            nearbyHosts = new Set();
            hostProximityByHost.set(observerSession.id, nearbyHosts);
        }

        for (const trackedHostId of nearbyHosts) {
            if (!hostSessions.has(trackedHostId)) {
                nearbyHosts.delete(trackedHostId);
            }
        }

        for (const otherSession of hostSessions.values()) {
            if (otherSession.id === observerSession.id) continue;

            const distance = getDistance(observerSession.location, otherSession.location);
            if (distance <= observerSession.rangeMeters) {
                if (!nearbyHosts.has(otherSession.id)) {
                    nearbyHosts.add(otherSession.id);
                    sendJson(observerClient.ws, 'hostEnteredProximity', serializePublicHost(otherSession));
                }
            } else {
                nearbyHosts.delete(otherSession.id);
            }
        }
    }
}

// --- Mock Host Simulation (gated behind ENABLE_MOCK_USERS) ---

function ensureSimulationStarted(seedLocation) {
    if (!enableMockUsers || simulationInterval) return;

    generateMockHosts(seedLocation);
    broadcastHosts();
    updateAllClientsEligibility();
    checkAllHostToHostProximity();

    simulationInterval = setInterval(() => {
        moveMockHosts();
        broadcastHosts();
        updateAllClientsEligibility();
        checkAllHostToHostProximity();
    }, SIMULATION_INTERVAL);
    if (simulationInterval.unref) {
        simulationInterval.unref();
    }
}

function stopSimulation() {
    if (simulationInterval) {
        clearInterval(simulationInterval);
        simulationInterval = null;
    }

    for (const timer of mockReplyTimers) {
        clearTimeout(timer);
    }
    mockReplyTimers.clear();

    for (const [sessionId, session] of hostSessions) {
        if (session.isMock) {
            hostSessions.delete(sessionId);
            sessionMessages.delete(sessionId);
            hostProximityByHost.delete(sessionId);
            for (const nearbySet of hostProximityByHost.values()) {
                nearbySet.delete(sessionId);
            }
        }
    }
}

function generateMockHosts(seedLocation) {
    const baseLat = seedLocation.lat;
    const baseLng = seedLocation.lng;
    const latScale = 111320;
    const lngScale = Math.max(1, 111320 * Math.cos((baseLat * Math.PI) / 180));

    for (let i = 0; i < MOCK_HOSTS_COUNT; i++) {
        const id = `mock-${crypto.randomBytes(4).toString('hex')}`;
        // Place the first mock Host within ~100m so a solo Visitor can test an in-range chat immediately;
        // place the rest 350m–900m away.
        const distanceMeters = i === 0 ? 80 + Math.random() * 40 : 350 + Math.random() * 550;
        const angle = Math.random() * 2 * Math.PI;
        const lat = baseLat + (Math.sin(angle) * distanceMeters) / latScale;
        const lng = baseLng + (Math.cos(angle) * distanceMeters) / lngScale;

        const now = Date.now();
        const preset = MOCK_DANCE_PRESETS[i % MOCK_DANCE_PRESETS.length];
        hostSessions.set(id, {
            id,
            hostName: `Host ${id.slice(0, 4)}`,
            hostAvatar: '',
            danceStyles: [...preset.danceStyles],
            skillLevel: preset.skillLevel,
            spotNote: preset.spotNote,
            location: { lat, lng },
            rangeMeters: DEFAULT_RANGE_METERS,
            startTime: new Date(now - Math.random() * 600000),
            endTime: new Date(now + (30 + Math.random() * 60) * 60000),
            isMock: true,
        });
        sessionMessages.set(id, []);
    }
}

function moveMockHosts() {
    for (const session of hostSessions.values()) {
        if (!session.isMock) continue;
        session.location.lat += (Math.random() - 0.5) * 0.0003;
        session.location.lng += (Math.random() - 0.5) * 0.0003;
    }
}

function scheduleMockHostReply(sessionId) {
    const timer = setTimeout(() => {
        mockReplyTimers.delete(timer);
        const session = hostSessions.get(sessionId);
        if (!session || !session.isMock) return;

        const reply = {
            id: crypto.randomUUID(),
            sessionId,
            senderId: session.id,
            senderName: `Host ${session.id.slice(0, 4)}`,
            isHostSender: true,
            text: "Hey! Welcome to this session area — come say hi!",
            timestamp: new Date().toISOString(),
        };

        recordSessionMessage(sessionId, reply);
        deliverMessageToEligibleClients(sessionId, reply);
    }, 1500);
    if (timer.unref) {
        timer.unref();
    }
    mockReplyTimers.add(timer);
}

    return {
        wss,
        httpServer,
        get port() {
            return actualPort();
        },
        getInternalStatsForTests() {
            return {
                hostSessionCount: hostSessions.size,
                clientConnectionCount: clientConnections.size,
                messageSessionCount: sessionMessages.size,
                totalMessages: Array.from(sessionMessages.values()).reduce((sum, list) => sum + list.length, 0),
                moderationReports: moderationReports.map((r) => ({ ...r })),
            };
        },
        close() {
            // Stop the heartbeat timer and explicitly close httpServer because wss.close()
            // does not close an externally passed http.Server. Calling closeAllConnections()
            // prevents idle HTTP keep-alive sockets from stalling graceful shutdown.
            if (heartbeatInterval) {
                clearInterval(heartbeatInterval);
                heartbeatInterval = null;
            }
            stopSimulation();
            for (const timer of hostExpirationTimers.values()) {
                clearTimeout(timer);
            }
            hostExpirationTimers.clear();
            for (const client of clientConnections.values()) {
                try {
                    client.ws.terminate();
                } catch {
                    // Ignore close errors during shutdown
                }
            }
            clientConnections.clear();
            hostSessions.clear();
            sessionMessages.clear();
            hostProximityByHost.clear();
            return new Promise((resolve) => {
                wss.close(() => {
                    if (typeof httpServer.closeAllConnections === 'function') {
                        httpServer.closeAllConnections();
                    }
                    httpServer.close(() => resolve());
                });
            });
        },
    };
}

// --- Validation, Serialization & Utility Helpers ---

function isValidLocation(loc) {
    return (
        loc != null &&
        typeof loc === 'object' &&
        typeof loc.lat === 'number' &&
        typeof loc.lng === 'number' &&
        Number.isFinite(loc.lat) &&
        Number.isFinite(loc.lng) &&
        loc.lat >= -90 &&
        loc.lat <= 90 &&
        loc.lng >= -180 &&
        loc.lng <= 180
    );
}

function clampRange(rangeMeters) {
    const parsed = Number(rangeMeters);
    if (!Number.isFinite(parsed)) return DEFAULT_RANGE_METERS;
    return Math.min(MAX_RANGE_METERS, Math.max(MIN_RANGE_METERS, Math.round(parsed)));
}

function clampDuration(durationMinutes) {
    const parsed = Number(durationMinutes);
    if (!Number.isFinite(parsed)) return DEFAULT_DURATION_MINUTES;
    return Math.min(MAX_DURATION_MINUTES, Math.max(MIN_DURATION_MINUTES, Math.round(parsed)));
}

function sanitizeProfile(profile) {
    if (!profile || typeof profile !== 'object') {
        return { nickname: '', avatar: '' };
    }
    const nickname = typeof profile.nickname === 'string'
        ? profile.nickname.trim().slice(0, MAX_NICKNAME_LENGTH)
        : '';
    const avatar = typeof profile.avatar === 'string'
        ? profile.avatar.trim().slice(0, MAX_AVATAR_LENGTH)
        : '';
    return { nickname, avatar };
}

function sanitizeSessionAttributes({ danceStyles, skillLevel, spotNote } = {}) {
    const cleanStyles = [];
    if (Array.isArray(danceStyles)) {
        const seen = new Set();
        for (const item of danceStyles) {
            if (typeof item !== 'string') continue;
            const trimmed = item.trim().slice(0, MAX_STYLE_LENGTH);
            if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
            seen.add(trimmed.toLowerCase());
            cleanStyles.push(trimmed);
            if (cleanStyles.length >= MAX_DANCE_STYLES) break;
        }
    }

    const cleanSkill = typeof skillLevel === 'string' && ALLOWED_SKILL_LEVELS.has(skillLevel)
        ? skillLevel
        : 'all';

    const cleanNote = typeof spotNote === 'string'
        ? spotNote.trim().slice(0, MAX_SPOT_NOTE_LENGTH)
        : '';

    return {
        danceStyles: cleanStyles,
        skillLevel: cleanSkill,
        spotNote: cleanNote,
    };
}

function fuzzLocation(loc, maxOffsetMeters = MAX_FUZZ_OFFSET_METERS, minOffsetMeters = MIN_FUZZ_OFFSET_METERS) {
    const safeMax = Math.max(0, maxOffsetMeters);
    const safeMin = Math.min(safeMax, Math.max(0, minOffsetMeters));
    if (safeMax === 0) {
        return { lat: loc.lat, lng: loc.lng };
    }
    const distance = safeMin + Math.random() * (safeMax - safeMin);
    const angle = Math.random() * 2 * Math.PI;
    const latScale = 111320;
    const lngScale = Math.max(1, 111320 * Math.cos((loc.lat * Math.PI) / 180));
    const lat = Math.max(-90, Math.min(90, loc.lat + (Math.sin(angle) * distance) / latScale));
    const lng = Math.max(-180, Math.min(180, loc.lng + (Math.cos(angle) * distance) / lngScale));
    return { lat, lng };
}

function serializePublicHost(session) {
    return {
        id: session.id,
        hostName: session.hostName || `Host ${session.id.slice(0, 4)}`,
        hostAvatar: session.hostAvatar || '',
        danceStyles: Array.isArray(session.danceStyles) ? session.danceStyles : [],
        skillLevel: session.skillLevel || 'all',
        spotNote: session.spotNote || '',
        location: { lat: session.location.lat, lng: session.location.lng },
        isApproximateLocation: Boolean(session.isApproximateLocation),
        rangeMeters: session.rangeMeters,
        startTime: session.startTime instanceof Date ? session.startTime.toISOString() : session.startTime,
        endTime: session.endTime instanceof Date ? session.endTime.toISOString() : session.endTime,
        isMock: Boolean(session.isMock),
    };
}

function sendJson(ws, type, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type, payload }));
    }
}

function areSetsEqual(a, b) {
    if (a.size !== b.size) return false;
    for (const item of a) {
        if (!b.has(item)) return false;
    }
    return true;
}

// Haversine formula (meters)
function getDistance(loc1, loc2) {
    const R = 6371e3;
    const φ1 = (loc1.lat * Math.PI) / 180;
    const φ2 = (loc2.lat * Math.PI) / 180;
    const Δφ = ((loc2.lat - loc1.lat) * Math.PI) / 180;
    const Δλ = ((loc2.lng - loc1.lng) * Math.PI) / 180;

    const a =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

if (require.main === module) {
    createServer();
}

module.exports = {
    createServer,
    getDistance,
    clampRange,
    clampDuration,
    fuzzLocation,
};
