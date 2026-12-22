import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, CircleMarker, useMap } from 'react-leaflet';
import { Crosshair, AlertTriangle, SlidersHorizontal, X } from 'lucide-react';
import { DANCE_STYLES, SKILL_LEVELS, getSkillLevelLabel } from '../../utils/danceOptions';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix for default marker icon in React Leaflet
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41],
});

L.Marker.prototype.options.icon = DefaultIcon;

const GEOLOCATION_OPTIONS = {
    enableHighAccuracy: true,
    timeout: 10000,
    maximumAge: 10000,
};

const UNSUPPORTED_GEO_MESSAGE = 'Geolocation is not supported by your browser.';

function getGeolocationErrorMessage(error) {
    switch (error?.code) {
        case 1:
            return 'Location permission was denied. Please allow location access and try again.';
        case 2:
            return 'Your location is currently unavailable. Please check your device settings and try again.';
        case 3:
            return 'Location request timed out. Please try again.';
        default:
            return 'Unable to determine your location. Please try again.';
    }
}

function formatRange(meters) {
    if (meters >= 1000) {
        const km = meters / 1000;
        return `${Number.isInteger(km) ? km : km.toFixed(1)}km`;
    }
    return `${meters}m`;
}

// Center map on the user's initial fix or when the user explicitly clicks Recenter
function MapUpdater({ center, recenterCount }) {
    const map = useMap();
    const hasCenteredRef = useRef(false);
    const lastRecenterRef = useRef(recenterCount);
    const lat = center?.[0];
    const lng = center?.[1];

    useEffect(() => {
        if (lat == null || lng == null) return;

        const shouldRecenter = recenterCount !== lastRecenterRef.current;
        if (!hasCenteredRef.current || shouldRecenter) {
            hasCenteredRef.current = true;
            lastRecenterRef.current = recenterCount;
            map.flyTo([lat, lng], 15);
        }
    }, [lat, lng, recenterCount, map]);

    return null;
}

// Re-calculate Leaflet container dimensions when the hidden Map tab becomes visible
function MapInvalidator({ isActive }) {
    const map = useMap();

    useEffect(() => {
        if (!isActive) return;

        map.invalidateSize();
        const timer = setTimeout(() => {
            map.invalidateSize();
        }, 350);

        return () => clearTimeout(timer);
    }, [isActive, map]);

    return null;
}

const MapView = ({
    currentUser,
    hostSessions = [],
    eligibleSessionIds = [],
    onLocationSelect,
    onLocationError,
    onSelectSession,
    onBlockSession,
    onReport,
    isActive,
}) => {
    const [detectedPosition, setDetectedPosition] = useState(null);
    const [geoError, setGeoError] = useState(() => (!navigator.geolocation ? UNSUPPORTED_GEO_MESSAGE : null));
    const [isLocating, setIsLocating] = useState(() => Boolean(navigator.geolocation) && !currentUser);
    const [watchAttempt, setWatchAttempt] = useState(0);
    const [recenterCount, setRecenterCount] = useState(0);
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [styleFilter, setStyleFilter] = useState('');
    const [skillFilter, setSkillFilter] = useState('all');
    const [inRangeOnly, setInRangeOnly] = useState(false);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const handleGeoSuccess = useCallback((pos) => {
        if (!isMountedRef.current) return;
        const newPos = [pos.coords.latitude, pos.coords.longitude];
        setDetectedPosition(newPos);
        setGeoError(null);
        setIsLocating(false);
        if (onLocationError) onLocationError(null);
        if (onLocationSelect) onLocationSelect({ lat: newPos[0], lng: newPos[1] });
    }, [onLocationError, onLocationSelect]);

    const handleGeoError = useCallback((error) => {
        if (!isMountedRef.current) return;
        const message = getGeolocationErrorMessage(error);
        setGeoError(message);
        setIsLocating(false);
        if (onLocationError) onLocationError(message);
    }, [onLocationError]);

    useEffect(() => {
        if (!navigator.geolocation) {
            if (onLocationError) onLocationError(UNSUPPORTED_GEO_MESSAGE);
            return;
        }

        let cancelled = false;
        const watchId = navigator.geolocation.watchPosition(
            (pos) => {
                if (!cancelled) handleGeoSuccess(pos);
            },
            (error) => {
                if (!cancelled) handleGeoError(error);
            },
            GEOLOCATION_OPTIONS
        );

        return () => {
            cancelled = true;
            navigator.geolocation.clearWatch(watchId);
        };
    }, [watchAttempt, handleGeoError, handleGeoSuccess, onLocationError]);

    const handleRetryLocation = () => {
        if (!navigator.geolocation) {
            setGeoError(UNSUPPORTED_GEO_MESSAGE);
            setIsLocating(false);
            if (onLocationError) onLocationError(UNSUPPORTED_GEO_MESSAGE);
            return;
        }

        setIsLocating(true);
        setGeoError(null);
        if (onLocationError) onLocationError(null);
        setWatchAttempt((attempt) => attempt + 1);
    };

    const currentLat = currentUser?.location?.lat;
    const currentLng = currentUser?.location?.lng;
    const position = useMemo(() => {
        if (currentLat != null && currentLng != null) {
            return [currentLat, currentLng];
        }
        return detectedPosition;
    }, [currentLat, currentLng, detectedPosition]);

    const eligibleSet = useMemo(() => new Set(eligibleSessionIds), [eligibleSessionIds]);
    const otherHosts = useMemo(
        () => hostSessions.filter((host) => host.id !== currentUser?.id),
        [hostSessions, currentUser?.id]
    );

    const filteredOtherHosts = useMemo(() => {
        return otherHosts.filter((host) => {
            if (styleFilter && !(host.danceStyles || []).some((s) => s.toLowerCase() === styleFilter.toLowerCase())) {
                return false;
            }
            if (skillFilter !== 'all' && host.skillLevel !== skillFilter) {
                return false;
            }
            if (inRangeOnly && !eligibleSet.has(host.id)) {
                return false;
            }
            return true;
        });
    }, [otherHosts, styleFilter, skillFilter, inRangeOnly, eligibleSet]);

    const activeFilterCount = (styleFilter ? 1 : 0) + (skillFilter !== 'all' ? 1 : 0) + (inRangeOnly ? 1 : 0);

    const clearFilters = () => {
        setStyleFilter('');
        setSkillFilter('all');
        setInRangeOnly(false);
    };

    if (!position) {
        if (geoError && !isLocating) {
            return (
                <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center text-white gap-4">
                    <div className="max-w-sm bg-white/10 backdrop-blur-md border border-red-500/30 rounded-2xl p-6 shadow-xl">
                        <h3 className="text-lg font-semibold text-red-200 mb-2">Location Unavailable</h3>
                        <p className="text-sm text-white/70 mb-5">{geoError}</p>
                        <button
                            onClick={handleRetryLocation}
                            className="px-5 py-2.5 bg-violet-600 hover:bg-violet-500 text-white rounded-xl transition-colors font-semibold text-sm"
                        >
                            Retry Location
                        </button>
                    </div>
                </div>
            );
        }

        return <div className="h-full w-full flex items-center justify-center text-white">Loading Map...</div>;
    }

    return (
        <div className="relative h-full w-full rounded-xl overflow-hidden shadow-2xl border border-white/10">
            {geoError && (
                <div className="absolute top-3 left-3 right-3 z-[1000] flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gray-900/90 backdrop-blur-md border border-amber-400/40 text-amber-100 text-xs shadow-lg">
                    <div className="flex items-center gap-2 min-w-0">
                        <AlertTriangle size={14} className="text-amber-300 shrink-0" />
                        <span className="truncate">{geoError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={handleRetryLocation}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-100 font-semibold shrink-0 transition-colors"
                    >
                        Retry
                    </button>
                </div>
            )}

            <div className="absolute top-3 right-3 z-[1000] flex flex-col items-end gap-2">
                <button
                    type="button"
                    onClick={() => setIsFilterOpen((open) => !open)}
                    className="px-3 py-1.5 rounded-full bg-gray-900/90 hover:bg-gray-800 text-white border border-white/20 shadow-lg backdrop-blur-md text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                    <SlidersHorizontal size={14} />
                    <span>Filter Hosts</span>
                    {activeFilterCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-violet-500 text-white text-[10px] font-bold">
                            {activeFilterCount}
                        </span>
                    )}
                </button>

                {isFilterOpen && (
                    <div className="w-64 p-3.5 rounded-2xl bg-gray-900/95 backdrop-blur-md border border-white/20 shadow-2xl text-white space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold">Filter Host Sessions</span>
                            <button
                                type="button"
                                aria-label="Close filters"
                                onClick={() => setIsFilterOpen(false)}
                                className="text-white/50 hover:text-white"
                            >
                                <X size={14} />
                            </button>
                        </div>

                        <div>
                            <label htmlFor="map-style-filter" className="block text-[11px] text-white/60 mb-1">
                                Dance style
                            </label>
                            <select
                                id="map-style-filter"
                                value={styleFilter}
                                onChange={(e) => setStyleFilter(e.target.value)}
                                className="w-full bg-black/40 text-white text-xs rounded-lg px-2.5 py-1.5 border border-white/15 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                            >
                                <option value="">All styles</option>
                                {DANCE_STYLES.map((style) => (
                                    <option key={style} value={style}>
                                        {style}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label htmlFor="map-skill-filter" className="block text-[11px] text-white/60 mb-1">
                                Skill level
                            </label>
                            <select
                                id="map-skill-filter"
                                value={skillFilter}
                                onChange={(e) => setSkillFilter(e.target.value)}
                                className="w-full bg-black/40 text-white text-xs rounded-lg px-2.5 py-1.5 border border-white/15 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                            >
                                {SKILL_LEVELS.map((level) => (
                                    <option key={level.value} value={level.value}>
                                        {level.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={inRangeOnly}
                                onChange={(e) => setInRangeOnly(e.target.checked)}
                                className="accent-violet-500"
                            />
                            <span>In chat range only</span>
                        </label>

                        <div className="flex items-center justify-between pt-1 border-t border-white/10 text-[11px] text-white/60">
                            <span>
                                Showing {filteredOtherHosts.length} of {otherHosts.length} hosts
                            </span>
                            {activeFilterCount > 0 && (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                    className="text-violet-300 hover:text-violet-200 font-medium"
                                >
                                    Reset
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <button
                type="button"
                onClick={() => setRecenterCount((c) => c + 1)}
                title="Recenter on my location"
                aria-label="Recenter on my location"
                className="absolute bottom-5 right-4 z-[1000] p-2.5 rounded-full bg-gray-900/90 hover:bg-gray-800 text-white border border-white/20 shadow-lg backdrop-blur-md transition-colors"
            >
                <Crosshair size={18} />
            </button>

            <MapContainer center={position} zoom={15} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    className="map-tiles"
                />
                <MapUpdater center={position} recenterCount={recenterCount} />
                <MapInvalidator isActive={isActive} />

                {/* Visitor's own position — strictly local, never visible to anyone else */}
                {!currentUser && detectedPosition && (
                    <CircleMarker
                        center={detectedPosition}
                        radius={8}
                        pathOptions={{ color: '#06b6d4', fillColor: '#22d3ee', fillOpacity: 0.9, weight: 2 }}
                    >
                        <Popup>
                            <div className="text-sm font-bold text-gray-800">You (Visitor)</div>
                            <div className="text-xs text-gray-600">Private — only visible to you</div>
                        </Popup>
                    </CircleMarker>
                )}

                {/* Current User's active Host session */}
                {currentUser && (() => {
                    const popupContent = (
                        <Popup>
                            <div className="text-sm font-bold text-gray-800">
                                {currentUser.hostAvatar ? `${currentUser.hostAvatar} ` : ''}
                                {currentUser.hostName || 'Your Host Session'}
                            </div>
                            <div className="text-xs text-gray-600">
                                Chat area: {formatRange(currentUser.rangeMeters || 500)}
                            </div>
                            {currentUser.isApproximateLocation && (
                                <div className="text-xs font-medium text-cyan-700">
                                    Approximate area — exact pin hidden
                                </div>
                            )}
                            {currentUser.skillLevel && (
                                <div className="text-xs text-gray-600">
                                    Level: {getSkillLevelLabel(currentUser.skillLevel)}
                                </div>
                            )}
                            {currentUser.danceStyles?.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                    {currentUser.danceStyles.map((style) => (
                                        <span key={style} className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-semibold">
                                            {style}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {currentUser.spotNote && (
                                <div className="text-xs text-gray-700 italic mt-1">{currentUser.spotNote}</div>
                            )}
                            {currentUser.endTime && (
                                <div className="text-xs text-gray-600">
                                    Active until {currentUser.endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => onSelectSession?.(currentUser.id)}
                                className="mt-2 w-full px-2.5 py-1 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded-md transition-colors"
                            >
                                Open Session Chat
                            </button>
                        </Popup>
                    );

                    return (
                        <>
                            {currentUser.isApproximateLocation ? (
                                <CircleMarker
                                    center={[currentUser.location.lat, currentUser.location.lng]}
                                    radius={14}
                                    pathOptions={{ color: '#06b6d4', fillColor: '#22d3ee', fillOpacity: 0.35, weight: 2, dashArray: '4 4' }}
                                >
                                    {popupContent}
                                </CircleMarker>
                            ) : (
                                <Marker position={[currentUser.location.lat, currentUser.location.lng]}>
                                    {popupContent}
                                </Marker>
                            )}
                            <Circle
                                center={[currentUser.location.lat, currentUser.location.lng]}
                                radius={currentUser.rangeMeters || 500}
                                pathOptions={
                                    currentUser.isApproximateLocation
                                        ? { color: '#06b6d4', fillColor: '#06b6d4', fillOpacity: 0.12, dashArray: '8 6' }
                                        : { color: '#8b5cf6', fillColor: '#8b5cf6', fillOpacity: 0.14 }
                                }
                            />
                        </>
                    );
                })()}

                {/* Other active Host sessions (visible to everyone, including Visitors outside range) */}
                {filteredOtherHosts.map((host) => {
                    const isInRange = eligibleSet.has(host.id);
                    const hostRange = host.rangeMeters || 500;
                    const displayName = host.hostName || `Host ${host.id.slice(0, 4)}`;
                    const endTimeLabel = host.endTime
                        ? host.endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : null;

                    const popupContent = (
                        <Popup>
                            <div className="text-sm font-bold text-gray-800">
                                {host.hostAvatar ? `${host.hostAvatar} ` : ''}
                                {displayName}
                            </div>
                            <div className="text-xs text-gray-600">
                                Chat area: {formatRange(hostRange)}
                            </div>
                            {host.isApproximateLocation && (
                                <div className="text-xs font-medium text-cyan-700">
                                    Approximate area — exact pin hidden
                                </div>
                            )}
                            {host.skillLevel && (
                                <div className="text-xs text-gray-600">
                                    Level: {getSkillLevelLabel(host.skillLevel)}
                                </div>
                            )}
                            {host.danceStyles?.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                    {host.danceStyles.map((style) => (
                                        <span key={style} className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-semibold">
                                            {style}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {host.spotNote && (
                                <div className="text-xs text-gray-700 italic mt-1">{host.spotNote}</div>
                            )}
                            {endTimeLabel && (
                                <div className="text-xs text-gray-600">
                                    Active until {endTimeLabel}
                                </div>
                            )}
                            {isInRange ? (
                                <div className="mt-2">
                                    <div className="text-xs font-semibold text-emerald-700 mb-1.5">
                                        Inside session area
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onSelectSession?.(host.id)}
                                        className="w-full px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-md transition-colors"
                                    >
                                        Open Session Chat
                                    </button>
                                </div>
                            ) : (
                                <div className="mt-1.5 text-xs text-amber-700">
                                    Enter this area to read &amp; send messages
                                </div>
                            )}
                            <div className="mt-2 pt-2 border-t border-gray-200 flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={() => onBlockSession?.(host.id)}
                                    className="text-[11px] text-gray-600 hover:text-red-600 font-medium"
                                >
                                    Block
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onReport?.({
                                        targetType: 'session',
                                        targetId: host.id,
                                        sessionId: host.id,
                                        label: displayName,
                                    })}
                                    className="text-[11px] text-gray-600 hover:text-amber-700 font-medium"
                                >
                                    Report
                                </button>
                            </div>
                        </Popup>
                    );

                    return (
                        <React.Fragment key={host.id}>
                            <Circle
                                center={[host.location.lat, host.location.lng]}
                                radius={hostRange}
                                pathOptions={
                                    isInRange
                                        ? { color: '#10b981', fillColor: '#10b981', fillOpacity: 0.12, dashArray: host.isApproximateLocation ? '8 6' : undefined }
                                        : { color: '#8b5cf6', fillColor: '#8b5cf6', fillOpacity: 0.06, dashArray: '6 6' }
                                }
                            />
                            {host.isApproximateLocation ? (
                                <CircleMarker
                                    center={[host.location.lat, host.location.lng]}
                                    radius={14}
                                    pathOptions={{ color: isInRange ? '#10b981' : '#8b5cf6', fillColor: isInRange ? '#34d399' : '#a78bfa', fillOpacity: 0.35, weight: 2, dashArray: '4 4' }}
                                >
                                    {popupContent}
                                </CircleMarker>
                            ) : (
                                <Marker position={[host.location.lat, host.location.lng]}>
                                    {popupContent}
                                </Marker>
                            )}
                        </React.Fragment>
                    );
                })}
            </MapContainer>
        </div>
    );
};

export default MapView;
