const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {
    extractMmdbFromTarGz,
    runDownloadGeoIp,
} = require('../scripts/download-geoip');

function writeTarOctal(header, start, length, value) {
    const octal = value.toString(8).padStart(length - 1, '0');
    header.write(octal, start, length - 1, 'ascii');
    header[start + length - 1] = 0;
}

function buildTarEntry(filePath, content, typeFlag = '0') {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512, 0);

    header.write(filePath.slice(0, 100), 0, 100, 'utf8');
    writeTarOctal(header, 100, 8, 0o644);
    writeTarOctal(header, 108, 8, 0);
    writeTarOctal(header, 116, 8, 0);
    writeTarOctal(header, 124, 12, data.length);
    writeTarOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156); // checksum field as spaces during calculation
    header[156] = typeFlag.charCodeAt(0);
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    const checksumStr = checksum.toString(8).padStart(6, '0');
    header.write(checksumStr, 148, 6, 'ascii');
    header[154] = 0;
    header[155] = 0x20;

    const paddingLength = (512 - (data.length % 512)) % 512;
    return Buffer.concat([header, data, Buffer.alloc(paddingLength, 0)]);
}

function createTarGz(entries) {
    const chunks = entries.map(({ name, content, typeFlag }) => buildTarEntry(name, content, typeFlag));
    chunks.push(Buffer.alloc(1024, 0)); // end-of-archive blocks
    return zlib.gzipSync(Buffer.concat(chunks));
}

function listen(server) {
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve(addr.port);
        });
    });
}

function closeServer(server) {
    return new Promise((resolve) => server.close(() => resolve()));
}

describe('download-geoip script', () => {
    const tempDirs = [];
    const servers = [];

    function makeTempDir() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'de-geoip-test-'));
        tempDirs.push(dir);
        return dir;
    }

    afterEach(async () => {
        while (servers.length > 0) {
            await closeServer(servers.pop());
        }
        while (tempDirs.length > 0) {
            fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
        }
    });

    it('skips cleanly without writing files when credentials are missing', async () => {
        const dataDir = makeTempDir();
        const logs = [];
        const logger = {
            log: (msg) => logs.push(msg),
            warn: (msg) => logs.push(msg),
        };

        const result = await runDownloadGeoIp({
            accountId: '',
            licenseKey: '',
            dataDir,
            logger,
        });

        assert.equal(result.skipped, true);
        assert.deepEqual(result.downloaded, []);
        assert.deepEqual(result.failed, []);
        assert.deepEqual(fs.readdirSync(dataDir), []);
        assert.equal(logs.some((line) => line.includes('Skipping GeoIP download')), true);
    });

    it('extracts the .mmdb file from a nested .tar.gz archive', () => {
        const expected = Buffer.from('FAKE_MMDB_BINARY_PAYLOAD');
        const archive = createTarGz([
            { name: 'GeoLite2-City_20260101/README.txt', content: 'MaxMind readme' },
            { name: 'GeoLite2-City_20260101/GeoLite2-City.mmdb', content: expected },
        ]);

        const extracted = extractMmdbFromTarGz(archive);
        assert.equal(extracted.filename, 'GeoLite2-City.mmdb');
        assert.deepEqual(extracted.data, expected);
    });

    it('sends Basic Auth to origin, strips it on cross-origin redirect, writes both DBs, and never logs secrets', async () => {
        const dataDir = makeTempDir();
        const accountId = 'acct-super-secret-123';
        const licenseKey = 'key-super-secret-456';
        const expectedAuth = `Basic ${Buffer.from(`${accountId}:${licenseKey}`).toString('base64')}`;

        const cityBytes = Buffer.from('CITY_MMDB_BYTES');
        const asnBytes = Buffer.from('ASN_MMDB_BYTES');
        const archives = {
            'GeoLite2-City': createTarGz([
                { name: 'GeoLite2-City_20260101/README.txt', content: 'readme' },
                { name: 'GeoLite2-City_20260101/GeoLite2-City.mmdb', content: cityBytes },
            ]),
            'GeoLite2-ASN': createTarGz([
                { name: 'GeoLite2-ASN_20260101/GeoLite2-ASN.mmdb', content: asnBytes },
            ]),
        };

        const originAuthHeaders = [];
        const storageAuthHeaders = [];

        const storageServer = http.createServer((req, res) => {
            storageAuthHeaders.push(req.headers.authorization || null);
            const edition = req.url.replace(/^\//, '');
            const payload = archives[edition];
            if (!payload) {
                res.writeHead(404);
                res.end();
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/gzip' });
            res.end(payload);
        });
        servers.push(storageServer);
        const storagePort = await listen(storageServer);

        const originUrls = [];
        const originServer = http.createServer((req, res) => {
            originAuthHeaders.push(req.headers.authorization || null);
            originUrls.push(req.url);
            const parsed = new URL(req.url, 'http://127.0.0.1');
            const match = parsed.pathname.match(/^\/geoip\/databases\/([^/]+)\/download$/);
            const edition = match ? decodeURIComponent(match[1]) : '';
            res.writeHead(302, { Location: `http://127.0.0.1:${storagePort}/${edition}` });
            res.end();
        });
        servers.push(originServer);
        const originPort = await listen(originServer);

        const logs = [];
        const logger = {
            log: (msg) => logs.push(msg),
            warn: (msg) => logs.push(msg),
        };

        const result = await runDownloadGeoIp({
            accountId,
            licenseKey,
            dataDir,
            baseUrl: `http://127.0.0.1:${originPort}/geoip/databases`,
            logger,
        });

        assert.equal(result.skipped, false);
        assert.equal(result.downloaded.length, 2);
        assert.equal(result.failed.length, 0);

        assert.deepEqual(originUrls, [
            '/geoip/databases/GeoLite2-City/download?suffix=tar.gz',
            '/geoip/databases/GeoLite2-ASN/download?suffix=tar.gz',
        ]);
        assert.deepEqual(originAuthHeaders, [expectedAuth, expectedAuth]);
        assert.deepEqual(storageAuthHeaders, [null, null]);

        assert.deepEqual(fs.readFileSync(path.join(dataDir, 'GeoLite2-City.mmdb')), cityBytes);
        assert.deepEqual(fs.readFileSync(path.join(dataDir, 'GeoLite2-ASN.mmdb')), asnBytes);

        const combinedLogs = logs.join('\n');
        assert.equal(combinedLogs.includes(accountId), false);
        assert.equal(combinedLogs.includes(licenseKey), false);
    });

    it('handles HTTP failures according to failOnError flag', async () => {
        const dataDir = makeTempDir();
        const accountId = 'acct-fail-test';
        const licenseKey = 'key-fail-test';

        const errorServer = http.createServer((req, res) => {
            res.writeHead(401);
            res.end('Unauthorized');
        });
        servers.push(errorServer);
        const port = await listen(errorServer);

        const logs = [];
        const logger = {
            log: (msg) => logs.push(msg),
            warn: (msg) => logs.push(msg),
        };

        const softResult = await runDownloadGeoIp({
            accountId,
            licenseKey,
            editions: ['GeoLite2-City'],
            dataDir,
            baseUrl: `http://127.0.0.1:${port}/geoip/databases`,
            failOnError: false,
            logger,
        });

        assert.equal(softResult.skipped, false);
        assert.equal(softResult.downloaded.length, 0);
        assert.equal(softResult.failed.length, 1);
        assert.match(softResult.failed[0].error, /HTTP 401/);
        assert.equal(logs.join('\n').includes(licenseKey), false);

        await assert.rejects(
            () =>
                runDownloadGeoIp({
                    accountId,
                    licenseKey,
                    editions: ['GeoLite2-City'],
                    dataDir,
                    baseUrl: `http://127.0.0.1:${port}/geoip/databases`,
                    failOnError: true,
                    logger,
                }),
            /HTTP 401/
        );
    });
});
