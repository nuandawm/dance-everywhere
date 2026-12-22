const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');
const { createServer, getDistance } = require('../index');
const { extractClientIp, isPrivateOrLocalIp, isHostingOrganization } = require('../geoIp');

const HOST_LOC = { lat: 40.7128, lng: -74.0060 };
// ~100m north of HOST_LOC
const NEAR_LOC = { lat: 40.7137, lng: -74.0060 };
// ~2km north of HOST_LOC
const FAR_LOC = { lat: 40.7308, lng: -74.0060 };
// ~500m east of HOST_LOC (separate overlapping/non-overlapping test spot)
const HOST_TWO_LOC = { lat: 40.7128, lng: -74.0001 };

function createTestClient(port, { headers } = {}) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`, headers ? { headers } : undefined);
        const events = [];
        const waiters = [];

        ws.on('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            events.push(msg);
            for (let i = waiters.length - 1; i >= 0; i--) {
                const waiter = waiters[i];
                if (waiter.predicate(msg)) {
                    waiters.splice(i, 1);
                    clearTimeout(waiter.timer);
                    waiter.resolve(msg);
                }
            }
        });

        const client = {
            ws,
            events,
            send(type, payload = {}) {
                ws.send(JSON.stringify({ type, payload }));
            },
            waitFor(predicate, timeoutMs = 2000, label = 'event') {
                const existing = events.find(predicate);
                if (existing) {
                    return Promise.resolve(existing);
                }
                return new Promise((res, rej) => {
                    const timer = setTimeout(() => {
                        const idx = waiters.findIndex((w) => w.resolve === res);
                        if (idx >= 0) waiters.splice(idx, 1);
                        rej(new Error(`Timed out waiting for ${label}`));
                    }, timeoutMs);
                    waiters.push({ predicate, resolve: res, timer });
                });
            },
            waitForNext(predicate, fromIndex, timeoutMs = 2000, label = 'next event') {
                const existing = events.slice(fromIndex).find(predicate);
                if (existing) {
                    return Promise.resolve(existing);
                }
                return new Promise((res, rej) => {
                    const wrappedPredicate = (msg) => {
                        const idx = events.indexOf(msg);
                        return idx >= fromIndex && predicate(msg);
                    };
                    const timer = setTimeout(() => {
                        const idx = waiters.findIndex((w) => w.resolve === res);
                        if (idx >= 0) waiters.splice(idx, 1);
                        rej(new Error(`Timed out waiting for ${label}`));
                    }, timeoutMs);
                    waiters.push({ predicate: wrappedPredicate, resolve: res, timer });
                });
            },
            close() {
                return new Promise((res) => {
                    if (ws.readyState === WebSocket.CLOSED) return res();
                    ws.once('close', () => res());
                    ws.close();
                });
            },
        };

        ws.once('open', () => resolve(client));
        ws.once('error', reject);
    });
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpRequest(port, path, method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
                body += chunk;
            });
            res.on('end', () => {
                resolve({ statusCode: res.statusCode, headers: res.headers, body });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

describe('DanceEverywhere Server Privacy & Session Tests', () => {
    let server;
    const clients = [];

    async function setup({ logger, ...serverOptions } = {}) {
        const logs = [];
        const testLogger = logger || {
            log: (...args) => logs.push(args.join(' ')),
            warn: (...args) => logs.push(args.join(' ')),
            error: (...args) => logs.push(args.join(' ')),
        };
        server = createServer({ port: 0, enableMockUsers: false, logger: testLogger, ...serverOptions });
        await new Promise((resolve) => server.wss.once('listening', resolve));
        return { port: server.port, logs };
    }

    async function connect(port, options) {
        const client = await createTestClient(port, options);
        clients.push(client);
        await client.waitFor((e) => e.type === 'hostsUpdated', 2000, 'initial hostsUpdated');
        return client;
    }

    afterEach(async () => {
        while (clients.length > 0) {
            await clients.pop().close();
        }
        if (server) {
            await server.close();
            server = null;
        }
    });

    it('never includes Visitors in any broadcast payload sent to Hosts or other Visitors', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitorA = await connect(port);
        const visitorB = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const hostSession = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;

        const visitorACoord = { lat: 40.713123, lng: -74.006456 };
        visitorA.send('updateLocation', { location: visitorACoord });
        visitorA.send('updateProfile', { profile: { nickname: 'SecretVisitor', avatar: '🎧' } });
        await delay(100);

        for (const recipient of [host, visitorB]) {
            const raw = JSON.stringify(recipient.events);
            assert.equal(raw.includes('40.713123'), false, 'Visitor lat leaked to broadcast');
            assert.equal(raw.includes('-74.006456'), false, 'Visitor lng leaked to broadcast');
            assert.equal(raw.includes('SecretVisitor'), false, 'Visitor nickname leaked to broadcast');
        }

        const latestHosts = [...host.events].reverse().find((e) => e.type === 'hostsUpdated').payload;
        assert.equal(latestHosts.length, 1);
        assert.equal(latestHosts[0].id, hostSession.id);
    });

    it('triggers zero alerts, events, or counts for a Host when a Visitor enters, moves, or leaves range', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id);
        await delay(50);

        const hostEventCountBefore = host.events.length;

        visitor.send('updateLocation', { location: FAR_LOC });
        await delay(40);
        visitor.send('updateLocation', { location: NEAR_LOC });
        await delay(40);
        visitor.send('updateLocation', { location: FAR_LOC });
        await delay(40);
        await visitor.close();
        await delay(60);

        assert.equal(
            host.events.length,
            hostEventCountBefore,
            `Host received unexpected events during Visitor movement: ${JSON.stringify(host.events.slice(hostEventCountBefore))}`
        );
    });

    it('blocks out-of-range Visitors from reading, receiving, or sending chat messages', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const outsider = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 300 });
        const sessionId = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;

        outsider.send('updateLocation', { location: FAR_LOC });
        await delay(40);

        const errIdx = outsider.events.length;
        outsider.send('getSessionMessages', { sessionId });
        const readErr = await outsider.waitForNext((e) => e.type === 'sessionChatError', errIdx);
        assert.equal(readErr.payload.code, 'OUT_OF_RANGE');

        const sendErrIdx = outsider.events.length;
        outsider.send('sendMessage', { sessionId, text: 'Sneaky message' });
        const writeErr = await outsider.waitForNext((e) => e.type === 'sessionChatError', sendErrIdx);
        assert.equal(writeErr.payload.code, 'OUT_OF_RANGE');

        host.send('sendMessage', { sessionId, text: 'Inside only!' });
        await host.waitFor((e) => e.type === 'newMessage' && e.payload.text === 'Inside only!');
        await delay(80);

        const leakedMsg = outsider.events.find((e) => e.type === 'newMessage');
        assert.equal(leakedMsg, undefined, 'Out-of-range Visitor received a live chat message');
    });

    it('allows in-range Visitors to read/send chat and revokes access immediately on exit', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 400 });
        const sessionId = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;

        visitor.send('updateLocation', { location: NEAR_LOC });
        await visitor.waitFor((e) => e.type === 'eligibleSessionsUpdated' && e.payload.includes(sessionId));

        visitor.send('sendMessage', { sessionId, text: 'Hello from inside!', profile: { nickname: 'Mia', avatar: '💃' } });
        const delivered = await host.waitFor((e) => e.type === 'newMessage' && e.payload.text === 'Hello from inside!');

        // Assert zero location metadata in chat payloads
        for (const forbidden of ['lat', 'lng', 'location', 'distance', 'coords']) {
            assert.equal(forbidden in delivered.payload, false, `Chat payload leaked field "${forbidden}"`);
        }
        assert.equal(delivered.payload.senderName, 'Mia');
        assert.equal(delivered.payload.senderAvatar, '💃');

        // Visitor leaves range
        const exitIdx = visitor.events.length;
        visitor.send('updateLocation', { location: FAR_LOC });
        await visitor.waitForNext((e) => e.type === 'eligibleSessionsUpdated' && !e.payload.includes(sessionId), exitIdx);

        const afterExitIdx = visitor.events.length;
        host.send('sendMessage', { sessionId, text: 'After you left' });
        await host.waitFor((e) => e.type === 'newMessage' && e.payload.text === 'After you left');
        visitor.send('sendMessage', { sessionId, text: 'Too late' });
        const err = await visitor.waitForNext((e) => e.type === 'sessionChatError', afterExitIdx);
        assert.equal(err.payload.code, 'OUT_OF_RANGE');
        await delay(50);

        const receivedAfterExit = visitor.events.slice(afterExitIdx).find((e) => e.type === 'newMessage');
        assert.equal(receivedAfterExit, undefined);
    });

    it('keeps overlapping Host session chats strictly independent', async () => {
        const { port } = await setup();
        const hostA = await connect(port);
        const hostB = await connect(port);
        const visitor = await connect(port);

        hostA.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 1000 });
        const idA = (await hostA.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;
        hostB.send('startSession', { userLocation: HOST_TWO_LOC, durationMinutes: 30, rangeMeters: 1000 });
        const idB = (await hostB.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;

        visitor.send('updateLocation', { location: NEAR_LOC });
        await visitor.waitFor((e) => e.type === 'eligibleSessionsUpdated' && e.payload.includes(idA) && e.payload.includes(idB));

        visitor.send('sendMessage', { sessionId: idA, text: 'Only for A' });
        await hostA.waitFor((e) => e.type === 'newMessage' && e.payload.text === 'Only for A');

        const historyIdx = visitor.events.length;
        visitor.send('getSessionMessages', { sessionId: idB });
        const histB = await visitor.waitForNext((e) => e.type === 'sessionMessages' && e.payload.sessionId === idB, historyIdx);
        assert.equal(histB.payload.messages.length, 0);
    });

    it('removes Host immediately on stop and clears its chat messages', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const sessionId = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;

        host.send('sendMessage', { sessionId, text: 'Temporary message' });
        await host.waitFor((e) => e.type === 'newMessage');

        const idx = visitor.events.length;
        host.send('stopSession');
        const hostsUpdate = await visitor.waitForNext((e) => e.type === 'hostsUpdated' && e.payload.length === 0, idx);
        assert.deepEqual(hostsUpdate.payload, []);

        const stats = server.getInternalStatsForTests();
        assert.equal(stats.hostSessionCount, 0);
        assert.equal(stats.messageSessionCount, 0);
    });

    it('auto-expires recovered Host sessions using remaining endTime and removes them from maps', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        const shortEnd = new Date(Date.now() + 5150).toISOString();
        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500, endTime: shortEnd });
        await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id);

        const idx = visitor.events.length;
        // Wait for server-side 5s clamped expiration
        const expiredHosts = await visitor.waitForNext(
            (e) => e.type === 'hostsUpdated' && e.payload.length === 0,
            idx,
            6500,
            'session auto-expiry'
        );
        assert.deepEqual(expiredHosts.payload, []);
    });

    it('fires hostEnteredProximity only for other active Hosts (never Visitors)', async () => {
        const { port } = await setup();
        const hostA = await connect(port);
        const hostB = await connect(port);
        const visitor = await connect(port);

        hostA.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        await hostA.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id);

        visitor.send('updateLocation', { location: NEAR_LOC });
        await delay(80);
        assert.equal(hostA.events.find((e) => e.type === 'hostEnteredProximity'), undefined);

        hostB.send('startSession', { userLocation: NEAR_LOC, durationMinutes: 30, rangeMeters: 500 });
        const alert = await hostA.waitFor((e) => e.type === 'hostEnteredProximity');
        assert.ok(alert.payload.id);
    });

    it('extends an active Host session and clamps to max 240 minutes', async () => {
        const { port } = await setup();
        const host = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const initial = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;
        const initialEnd = new Date(initial.endTime).getTime();

        const idx = host.events.length;
        host.send('extendSession', { additionalMinutes: 30 });
        const extended = (await host.waitForNext((e) => e.type === 'sessionUpdated' && e.payload?.id, idx)).payload;
        const extendedEnd = new Date(extended.endTime).getTime();
        assert.ok(extendedEnd >= initialEnd + 29 * 60000);

        const idx2 = host.events.length;
        host.send('extendSession', { additionalMinutes: 120 });
        const afterBig = (await host.waitForNext((e) => e.type === 'sessionUpdated' && e.payload?.id, idx2)).payload;
        assert.ok(new Date(afterBig.endTime).getTime() <= Date.now() + 240 * 60000 + 2000);
    });

    it('offsets public pin and enforces chat range around fuzzed center when approximate location is enabled', async () => {
        const { port } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        host.send('startSession', {
            userLocation: HOST_LOC,
            durationMinutes: 30,
            rangeMeters: 500,
            isApproximateLocation: true,
        });
        const session = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;
        assert.equal(session.isApproximateLocation, true);

        const offset = getDistance(HOST_LOC, session.location);
        assert.ok(offset >= 75 && offset <= 185, `Expected fuzz offset between ~80m and ~180m, got ${offset}m`);

        // Visitor standing at the fuzzed center MUST be eligible
        visitor.send('updateLocation', { location: session.location });
        const elig = await visitor.waitFor((e) => e.type === 'eligibleSessionsUpdated' && e.payload.includes(session.id));
        assert.ok(elig.payload.includes(session.id));
    });

    it('stores moderation reports without any reporter or Visitor coordinates', async () => {
        const { port } = await setup();
        const reporter = await connect(port);

        const secretLoc = { lat: 51.5074123, lng: -0.1277456 };
        reporter.send('updateLocation', { location: secretLoc });
        reporter.send('reportContent', {
            targetType: 'session',
            targetId: 'sess-123',
            sessionId: 'sess-123',
            reason: 'Harassment',
            details: 'Unsafe behavior',
        });

        const receipt = await reporter.waitFor((e) => e.type === 'reportSubmitted');
        assert.equal(receipt.payload.targetType, 'session');
        assert.equal(receipt.payload.targetId, 'sess-123');

        const reports = server.getInternalStatsForTests().moderationReports;
        assert.equal(reports.length, 1);
        const serialized = JSON.stringify(reports[0]);
        assert.equal(serialized.includes('51.5074123'), false);
        assert.equal(serialized.includes('-0.1277456'), false);
        assert.equal(serialized.includes('location'), false);
    });

    it('never writes Visitor coordinates to server logs across full lifecycle', async () => {
        const { port, logs } = await setup();
        const host = await connect(port);
        const visitor = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const sessionId = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;

        visitor.send('updateLocation', { location: { lat: 48.8566123, lng: 2.3522456 } });
        visitor.send('updateLocation', { location: { lat: 40.7131999, lng: -74.0062888 } });
        visitor.send('sendMessage', { sessionId, text: 'Hi!' });
        visitor.send('reportContent', { targetType: 'session', targetId: sessionId, reason: 'Other' });
        await delay(50);
        await visitor.close();
        await delay(50);

        const combinedLogs = logs.join('\n');
        for (const fragment of ['48.8566', '2.3522', '40.7131999', '-74.0062888']) {
            assert.equal(combinedLogs.includes(fragment), false, `Server log leaked Visitor coordinate: ${fragment}`);
        }
    });

    it('responds 200 OK to HTTP health checks without exposing user or location data', async () => {
        const { port } = await setup();

        const health = await httpRequest(port, '/health', 'GET');
        assert.equal(health.statusCode, 200);
        assert.match(health.headers['content-type'], /application\/json/);
        assert.deepEqual(JSON.parse(health.body), { status: 'ok' });

        const root = await httpRequest(port, '/', 'GET');
        assert.equal(root.statusCode, 200);
        assert.match(root.headers['content-type'], /application\/json/);
        assert.deepEqual(JSON.parse(root.body), { status: 'ok' });

        const headHealth = await httpRequest(port, '/health', 'HEAD');
        assert.equal(headHealth.statusCode, 200);
        assert.equal(headHealth.body, '');

        const notFound = await httpRequest(port, '/does-not-exist', 'GET');
        assert.equal(notFound.statusCode, 404);
    });

    it('sends WebSocket ping heartbeats and keeps responsive clients connected', async () => {
        const logger = { log: () => {}, error: () => {} };
        server = createServer({ port: 0, enableMockUsers: false, heartbeatIntervalMs: 40, logger });
        await new Promise((resolve) => server.wss.once('listening', resolve));

        const client = await connect(server.port);
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Timed out waiting for ping heartbeat')), 250);
            client.ws.once('ping', () => {
                clearTimeout(timer);
                resolve();
            });
        });

        // Allow several heartbeat intervals; ws auto-replies with pong so the socket stays open
        await delay(120);
        assert.equal(client.ws.readyState, WebSocket.OPEN);
    });

    it('extractClientIp handles single IPs, spoofed x-forwarded-for, IPv4-mapped IPv6, and trustProxy', () => {
        assert.equal(
            extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.10' }, socket: { remoteAddress: '10.0.0.1' } }),
            '203.0.113.10'
        );
        // Ignore spoofed leftmost IP; pick rightmost non-private IP before internal proxy hop
        assert.equal(
            extractClientIp({
                headers: { 'x-forwarded-for': '198.51.100.99, 203.0.113.42, 10.0.0.5' },
                socket: { remoteAddress: '127.0.0.1' },
            }),
            '203.0.113.42'
        );
        assert.equal(
            extractClientIp({
                headers: { 'x-forwarded-for': '::ffff:203.0.113.7' },
                socket: { remoteAddress: '::1' },
            }),
            '203.0.113.7'
        );
        assert.equal(
            extractClientIp(
                { headers: { 'x-forwarded-for': '203.0.113.10' }, socket: { remoteAddress: '::ffff:198.51.100.2' } },
                { trustProxy: false }
            ),
            '198.51.100.2'
        );
        assert.equal(isPrivateOrLocalIp('10.0.0.1'), true);
        assert.equal(isPrivateOrLocalIp('100.64.0.1'), true);
        assert.equal(isPrivateOrLocalIp('203.0.113.10'), false);
        assert.equal(isHostingOrganization('DigitalOcean, LLC'), true);
        assert.equal(isHostingOrganization('Comcast Cable Communications'), false);
    });

    it('allows startSession when claimed GPS is within GeoIP maxDistanceKm', async () => {
        const { port } = await setup({
            geoIpLookup: (ip) => (ip === '203.0.113.10' ? { lat: 40.75, lng: -73.99, accuracyRadiusKm: 20, isHostingAsn: false } : null),
            geoIpMaxDistanceKm: 500,
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.10' } });

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const session = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;
        assert.ok(session.id);
        assert.equal(host.events.find((e) => e.type === 'sessionError'), undefined);
    });

    it('rejects startSession with LOCATION_IP_MISMATCH without leaking IP, coords, or distance', async () => {
        const paris = { lat: 48.8566, lng: 2.3522 };
        const { port, logs } = await setup({
            geoIpLookup: (ip) => (ip === '203.0.113.55' ? { lat: paris.lat, lng: paris.lng, accuracyRadiusKm: 20, isHostingAsn: false } : null),
            geoIpMaxDistanceKm: 500,
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.55' } });
        const observer = await connect(port);

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const err = await host.waitFor((e) => e.type === 'sessionError');
        assert.equal(err.payload.code, 'LOCATION_IP_MISMATCH');
        assert.match(err.payload.message, /VPN/i);

        await delay(50);
        assert.equal(server.getInternalStatsForTests().hostSessionCount, 0);
        assert.equal(observer.events.every((e) => e.type !== 'hostsUpdated' || e.payload.length === 0), true);

        const combined = JSON.stringify(err) + '\n' + logs.join('\n');
        for (const secret of ['203.0.113.55', '48.8566', '2.3522', '40.7128', '-74.006']) {
            assert.equal(combined.includes(secret), false, `GeoIP error/log leaked "${secret}"`);
        }
    });

    it('allows startSession when MaxMind accuracyRadiusKm covers the IP-to-GPS distance', async () => {
        // ~600km apart, exceeds 500km default but within accuracyRadiusKm=800
        const { port } = await setup({
            geoIpLookup: (ip) => (ip === '203.0.113.77' ? { lat: 45.5, lng: -73.5, accuracyRadiusKm: 800, isHostingAsn: false } : null),
            geoIpMaxDistanceKm: 500,
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.77' } });

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const session = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;
        assert.ok(session.id);
    });

    it('rejects startSession with HOSTING_NETWORK_BLOCKED for hosting/VPN ASNs', async () => {
        const { port } = await setup({
            geoIpLookup: (ip) => (ip === '203.0.113.88' ? { lat: HOST_LOC.lat, lng: HOST_LOC.lng, accuracyRadiusKm: 10, isHostingAsn: true } : null),
            geoIpBlockHostingAsn: true,
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.88' } });

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const err = await host.waitFor((e) => e.type === 'sessionError');
        assert.equal(err.payload.code, 'HOSTING_NETWORK_BLOCKED');
        assert.equal(server.getInternalStatsForTests().hostSessionCount, 0);
    });

    it('silently drops spoofed remote Visitor updateLocation without unlocking chat or alerting Host', async () => {
        const { port, logs } = await setup({
            geoIpLookup: (ip) => {
                if (ip === '203.0.113.11') return { lat: HOST_LOC.lat, lng: HOST_LOC.lng, accuracyRadiusKm: 20, isHostingAsn: false };
                if (ip === '203.0.113.99') return { lat: 48.8566, lng: 2.3522, accuracyRadiusKm: 20, isHostingAsn: false };
                return null;
            },
            geoIpMaxDistanceKm: 500,
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.11' } });
        const remoteVisitor = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.99' } });

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const sessionId = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload.id;
        await delay(40);
        const hostEventCountBefore = host.events.length;

        remoteVisitor.send('updateLocation', { location: NEAR_LOC });
        remoteVisitor.send('getSessionMessages', { sessionId });
        const readErr = await remoteVisitor.waitFor((e) => e.type === 'sessionChatError');
        assert.equal(readErr.payload.code, 'OUT_OF_RANGE');

        await delay(60);
        assert.equal(remoteVisitor.events.find((e) => e.type === 'sessionError'), undefined);
        assert.equal(remoteVisitor.events.some((e) => e.type === 'eligibleSessionsUpdated' && e.payload.includes(sessionId)), false);
        assert.equal(host.events.length, hostEventCountBefore);
        assert.equal(logs.join('\n').includes('203.0.113.99'), false);
    });

    it('fails open when geoIpCityDbPath points to a missing file', async () => {
        const { port, logs } = await setup({
            geoIpCityDbPath: 'C:/nonexistent/path/GeoLite2-City.mmdb',
        });
        const host = await connect(port, { headers: { 'x-forwarded-for': '203.0.113.10' } });

        host.send('startSession', { userLocation: HOST_LOC, durationMinutes: 30, rangeMeters: 500 });
        const session = (await host.waitFor((e) => e.type === 'sessionUpdated' && e.payload?.id)).payload;
        assert.ok(session.id);
        assert.equal(logs.some((line) => line.includes('GeoIP city database unavailable')), true);
    });
});
