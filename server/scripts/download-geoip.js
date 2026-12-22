const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DEFAULT_EDITIONS = ['GeoLite2-City', 'GeoLite2-ASN'];
const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');
const MAXMIND_DOWNLOAD_BASE = 'https://download.maxmind.com/geoip/databases';
const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const USER_AGENT = 'DanceEverywhere-GeoIP-Updater/1.0';

function readNullTerminatedAscii(buffer, start, end) {
    let stop = start;
    while (stop < end && buffer[stop] !== 0) {
        stop++;
    }
    return buffer.toString('utf8', start, stop);
}

function parseTarOctal(buffer, start, end) {
    const raw = readNullTerminatedAscii(buffer, start, end).trim();
    if (!raw) return 0;
    const parsed = parseInt(raw, 8);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function extractMmdbFromTarGz(tarGzBuffer) {
    if (!Buffer.isBuffer(tarGzBuffer) || tarGzBuffer.length === 0) {
        throw new Error('Archive buffer is empty.');
    }

    const tarBuffer = zlib.gunzipSync(tarGzBuffer);
    let offset = 0;
    let pendingLongName = null;

    while (offset + 512 <= tarBuffer.length) {
        const header = tarBuffer.subarray(offset, offset + 512);
        offset += 512;

        // End-of-archive marker is two 512-byte zero blocks (first zero block is sufficient to stop)
        let isZeroBlock = true;
        for (let i = 0; i < 512; i++) {
            if (header[i] !== 0) {
                isZeroBlock = false;
                break;
            }
        }
        if (isZeroBlock) break;

        const name = readNullTerminatedAscii(header, 0, 100);
        const size = parseTarOctal(header, 124, 136);
        const typeFlag = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
        const prefix = readNullTerminatedAscii(header, 345, 500);

        const dataStart = offset;
        const dataEnd = dataStart + size;
        if (dataEnd > tarBuffer.length) {
            throw new Error('Truncated tar archive.');
        }

        const paddedSize = Math.ceil(size / 512) * 512;
        offset = dataStart + paddedSize;

        // GNU long filename header
        if (typeFlag === 'L') {
            pendingLongName = tarBuffer.toString('utf8', dataStart, dataEnd).replace(/\0+$/, '');
            continue;
        }

        const fullName = pendingLongName || (prefix ? `${prefix}/${name}` : name);
        pendingLongName = null;

        if (typeFlag === '0' && fullName.toLowerCase().endsWith('.mmdb')) {
            return {
                filename: path.basename(fullName),
                data: Buffer.from(tarBuffer.subarray(dataStart, dataEnd)),
            };
        }
    }

    throw new Error('No .mmdb file found in archive.');
}

async function fetchWithBasicAuthRedirect(
    initialUrl,
    { accountId, licenseKey, maxRedirects = 5 } = {}
) {
    let currentUrl = new URL(initialUrl);
    const initialOrigin = currentUrl.origin;
    const authHeader = `Basic ${Buffer.from(`${accountId}:${licenseKey}`).toString('base64')}`;

    for (let redirects = 0; redirects <= maxRedirects; redirects++) {
        const headers = { 'User-Agent': USER_AGENT };
        if (redirects === 0 || currentUrl.origin === initialOrigin) {
            headers.Authorization = authHeader;
        }

        const res = await fetch(currentUrl.toString(), {
            method: 'GET',
            headers,
            redirect: 'manual',
        });

        if (REDIRECT_STATUS_CODES.has(res.status)) {
            const location = res.headers.get('location');
            if (!location) {
                throw new Error(`Redirect response (HTTP ${res.status}) missing Location header.`);
            }
            if (redirects === maxRedirects) {
                throw new Error(`Too many redirects (max ${maxRedirects}).`);
            }
            currentUrl = new URL(location, currentUrl);
            continue;
        }

        if (!res.ok) {
            throw new Error(`Download failed with HTTP ${res.status}.`);
        }

        return Buffer.from(await res.arrayBuffer());
    }

    throw new Error(`Too many redirects (max ${maxRedirects}).`);
}

function sanitizeErrorMessage(err, secrets = []) {
    let message = err instanceof Error ? err.message : String(err || 'Unknown error');
    for (const secret of secrets) {
        if (typeof secret === 'string' && secret.length > 0) {
            message = message.split(secret).join('[REDACTED]');
        }
    }
    return message;
}

async function downloadEdition({
    editionId,
    dataDir = DEFAULT_DATA_DIR,
    accountId,
    licenseKey,
    baseUrl = MAXMIND_DOWNLOAD_BASE,
    logger = console,
}) {
    const url = `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(editionId)}/download?suffix=tar.gz`;
    const archiveBuffer = await fetchWithBasicAuthRedirect(url, { accountId, licenseKey });
    const extracted = extractMmdbFromTarGz(archiveBuffer);

    fs.mkdirSync(dataDir, { recursive: true });
    const targetPath = path.join(dataDir, `${editionId}.mmdb`);
    const tempPath = `${targetPath}.tmp`;

    fs.writeFileSync(tempPath, extracted.data);
    fs.renameSync(tempPath, targetPath);

    const sizeMb = (extracted.data.length / (1024 * 1024)).toFixed(2);
    logger.log?.(`Downloaded ${editionId}.mmdb (${sizeMb} MB)`);

    return {
        editionId,
        targetPath,
        sizeBytes: extracted.data.length,
    };
}

function parseEditions(editions) {
    if (Array.isArray(editions)) {
        return editions.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof editions === 'string' && editions.trim()) {
        return editions
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return [...DEFAULT_EDITIONS];
}

async function runDownloadGeoIp({
    accountId = process.env.MAXMIND_ACCOUNT_ID || '',
    licenseKey = process.env.MAXMIND_LICENSE_KEY || '',
    editions = process.env.GEOIP_EDITIONS,
    dataDir = process.env.GEOIP_DATA_DIR || DEFAULT_DATA_DIR,
    failOnError = process.env.GEOIP_FAIL_ON_ERROR === 'true',
    baseUrl = MAXMIND_DOWNLOAD_BASE,
    logger = console,
} = {}) {
    const trimmedAccountId = String(accountId).trim();
    const trimmedLicenseKey = String(licenseKey).trim();

    if (!trimmedAccountId || !trimmedLicenseKey) {
        logger.log?.('Skipping GeoIP download: MAXMIND_ACCOUNT_ID and MAXMIND_LICENSE_KEY are not set.');
        return { skipped: true, downloaded: [], failed: [] };
    }

    const editionList = parseEditions(editions);
    const downloaded = [];
    const failed = [];

    for (const editionId of editionList) {
        try {
            const result = await downloadEdition({
                editionId,
                dataDir,
                accountId: trimmedAccountId,
                licenseKey: trimmedLicenseKey,
                baseUrl,
                logger,
            });
            downloaded.push(result);
        } catch (err) {
            const safeMessage = sanitizeErrorMessage(err, [trimmedAccountId, trimmedLicenseKey]);
            if (failOnError) {
                throw new Error(`Failed to download ${editionId}: ${safeMessage}`);
            }
            logger.warn?.(`Warning: failed to download ${editionId}: ${safeMessage}`);
            failed.push({ editionId, error: safeMessage });
        }
    }

    return { skipped: false, downloaded, failed };
}

if (require.main === module) {
    runDownloadGeoIp().catch((err) => {
        console.error(err.message);
        process.exitCode = 1;
    });
}

module.exports = {
    DEFAULT_EDITIONS,
    extractMmdbFromTarGz,
    fetchWithBasicAuthRedirect,
    downloadEdition,
    runDownloadGeoIp,
};
