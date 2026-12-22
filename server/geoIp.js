const fs = require('fs');
const net = require('net');
const { Reader } = require('maxmind');

const DEFAULT_MAX_DISTANCE_KM = 500;

const HOSTING_ORG_PATTERNS = [
    /\bamazon\b/i,
    /\baws\b/i,
    /\bgoogle cloud\b/i,
    /\bmicrosoft azure\b/i,
    /\bdigitalocean\b/i,
    /\bhetzner\b/i,
    /\bovh\b/i,
    /\blinode\b/i,
    /\bvultr\b/i,
    /\bchoopa\b/i,
    /\boracle cloud\b/i,
    /\balibaba\b/i,
    /\bcontabo\b/i,
    /\bscaleway\b/i,
    /\bleaseweb\b/i,
    /\bm247\b/i,
    /\bdatacamp\b/i,
    /\bclouvider\b/i,
    /\bserverius\b/i,
    /\bfrantech\b/i,
    /\bbuyvm\b/i,
    /\bfly\.io\b/i,
    /\brender\b/i,
    /\bnordvpn\b/i,
    /\bmullvad\b/i,
    /\bexpressvpn\b/i,
    /\bsurfshark\b/i,
    /\bprotonvpn\b/i,
    /\bcyberghost\b/i,
    /\bprivate internet access\b/i,
];

function normalizeIp(rawIp) {
    if (typeof rawIp !== 'string') return null;
    let ip = rawIp.trim();
    if (!ip) return null;

    if (ip.startsWith('[') && ip.endsWith(']')) {
        ip = ip.slice(1, -1);
    }

    if (ip.toLowerCase().startsWith('::ffff:')) {
        const mapped = ip.slice(7);
        if (net.isIP(mapped) === 4) {
            return mapped;
        }
    }

    const version = net.isIP(ip);
    if (version === 4 || version === 6) {
        return ip;
    }

    return null;
}

function isPrivateOrLocalIp(ip) {
    const normalized = normalizeIp(ip);
    if (!normalized) return true;

    const version = net.isIP(normalized);
    if (version === 4) {
        const parts = normalized.split('.').map(Number);
        const [a, b] = parts;
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        return false;
    }

    const lower = normalized.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    // Unique local address fc00::/7 (fc.. or fd..)
    if (/^f[cd]/i.test(lower)) return true;
    // Link-local fe80::/10 (fe8., fe9., fea., feb.)
    if (/^fe[89ab]/i.test(lower)) return true;
    return false;
}

function extractClientIp(req, { trustProxy = true } = {}) {
    if (!req) return null;

    if (trustProxy) {
        const forwarded = req.headers?.['x-forwarded-for'];
        if (typeof forwarded === 'string' && forwarded.trim()) {
            const candidates = forwarded
                .split(',')
                .map((entry) => normalizeIp(entry))
                .filter(Boolean);

            for (let i = candidates.length - 1; i >= 0; i--) {
                if (!isPrivateOrLocalIp(candidates[i])) {
                    return candidates[i];
                }
            }

            if (candidates.length > 0) {
                return candidates[candidates.length - 1];
            }
        }
    }

    return normalizeIp(req.socket?.remoteAddress);
}

function isHostingOrganization(orgName) {
    if (typeof orgName !== 'string' || !orgName.trim()) return false;
    return HOSTING_ORG_PATTERNS.some((pattern) => pattern.test(orgName));
}

function createGeoIpLookup({ cityDbPath, asnDbPath, logger = console } = {}) {
    let cityReader = null;
    let asnReader = null;

    if (typeof cityDbPath === 'string' && cityDbPath.trim()) {
        try {
            const buffer = fs.readFileSync(cityDbPath.trim());
            cityReader = new Reader(buffer);
            logger.log?.('GeoIP city database loaded');
        } catch (err) {
            const reason = err?.code || err?.name || 'error';
            logger.warn?.(`GeoIP city database unavailable (${reason}); IP plausibility check disabled`);
            cityReader = null;
        }
    }

    if (typeof asnDbPath === 'string' && asnDbPath.trim()) {
        try {
            const buffer = fs.readFileSync(asnDbPath.trim());
            asnReader = new Reader(buffer);
            logger.log?.('GeoIP ASN database loaded');
        } catch (err) {
            const reason = err?.code || err?.name || 'error';
            logger.warn?.(`GeoIP ASN database unavailable (${reason}); hosting network check disabled`);
            asnReader = null;
        }
    }

    const enabled = Boolean(cityReader || asnReader);

    return {
        enabled,
        lookup(ip) {
            if (!enabled || !ip || isPrivateOrLocalIp(ip)) return null;

            let city = null;
            let asn = null;

            if (cityReader) {
                try {
                    city = cityReader.get(ip);
                } catch {
                    city = null;
                }
            }

            if (asnReader) {
                try {
                    asn = asnReader.get(ip);
                } catch {
                    asn = null;
                }
            }

            const rawLat = city?.location?.latitude;
            const rawLng = city?.location?.longitude;
            const hasCoords = Number.isFinite(rawLat) && Number.isFinite(rawLng);
            const accuracyRadiusKm = Number.isFinite(city?.location?.accuracy_radius)
                ? city.location.accuracy_radius
                : 0;
            const isHostingAsn = Boolean(
                asn?.autonomous_system_organization &&
                isHostingOrganization(asn.autonomous_system_organization)
            );

            if (!hasCoords && !isHostingAsn) {
                return null;
            }

            // Never retain raw IP, city name, or organization name
            return {
                lat: hasCoords ? rawLat : null,
                lng: hasCoords ? rawLng : null,
                accuracyRadiusKm,
                isHostingAsn,
            };
        },
    };
}

function evaluateLocationPlausibility(
    claimedLocation,
    ipGeo,
    { maxDistanceKm = DEFAULT_MAX_DISTANCE_KM, blockHostingAsn = true, getDistanceMeters } = {}
) {
    if (!ipGeo) {
        return { allowed: true };
    }

    if (blockHostingAsn && ipGeo.isHostingAsn) {
        return {
            allowed: false,
            code: 'HOSTING_NETWORK_BLOCKED',
            message: 'Hosting a session from a VPN, proxy, or datacenter network is not allowed. Please switch to a regular network and try again.',
        };
    }

    if (
        Number.isFinite(ipGeo.lat) &&
        Number.isFinite(ipGeo.lng) &&
        typeof getDistanceMeters === 'function'
    ) {
        const distanceKm = getDistanceMeters(claimedLocation, { lat: ipGeo.lat, lng: ipGeo.lng }) / 1000;
        const effectiveMaxKm = Math.max(
            maxDistanceKm,
            Number.isFinite(ipGeo.accuracyRadiusKm) ? ipGeo.accuracyRadiusKm : 0
        );

        if (distanceKm > effectiveMaxKm) {
            return {
                allowed: false,
                code: 'LOCATION_IP_MISMATCH',
                message: 'Your GPS location appears too far from your network location. If you are using a VPN or proxy, please disable it to host a session.',
            };
        }
    }

    return { allowed: true };
}

module.exports = {
    DEFAULT_MAX_DISTANCE_KM,
    normalizeIp,
    isPrivateOrLocalIp,
    extractClientIp,
    isHostingOrganization,
    createGeoIpLookup,
    evaluateLocationPlausibility,
};
