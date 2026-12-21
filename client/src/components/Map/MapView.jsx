import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix for default marker icon in React Leaflet
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

const GEOLOCATION_OPTIONS = {
    enableHighAccuracy: true,
    timeout: 10000,
    maximumAge: 60000,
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

// Component to center map on user
function MapUpdater({ center }) {
    const map = useMap();
    const lat = center?.[0];
    const lng = center?.[1];

    useEffect(() => {
        if (lat != null && lng != null) {
            map.flyTo([lat, lng], 15);
        }
    }, [lat, lng, map]);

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

const MapView = ({ currentUser, otherUsers, onLocationSelect, onLocationError, isActive }) => {
    const [detectedPosition, setDetectedPosition] = useState(null);
    const [geoError, setGeoError] = useState(() => (!navigator.geolocation ? UNSUPPORTED_GEO_MESSAGE : null));
    const [isLocating, setIsLocating] = useState(() => Boolean(navigator.geolocation) && !currentUser);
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
        if (currentUser) return;

        if (!navigator.geolocation) {
            if (onLocationError) onLocationError(UNSUPPORTED_GEO_MESSAGE);
            return;
        }

        let cancelled = false;
        navigator.geolocation.getCurrentPosition(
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
        };
    }, [currentUser, handleGeoError, handleGeoSuccess, onLocationError]);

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

        navigator.geolocation.getCurrentPosition(
            handleGeoSuccess,
            handleGeoError,
            GEOLOCATION_OPTIONS
        );
    };

    const currentLat = currentUser?.location?.lat;
    const currentLng = currentUser?.location?.lng;
    const position = useMemo(() => {
        if (currentLat != null && currentLng != null) {
            return [currentLat, currentLng];
        }
        return detectedPosition;
    }, [currentLat, currentLng, detectedPosition]);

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
        <div className="h-full w-full rounded-xl overflow-hidden shadow-2xl border border-white/10">
            <MapContainer center={position} zoom={15} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    className="map-tiles"
                />
                <MapUpdater center={position} />
                <MapInvalidator isActive={isActive} />

                {/* Current User */}
                {currentUser && (
                    <>
                        <Marker position={[currentUser.location.lat, currentUser.location.lng]}>
                            <Popup>You are here</Popup>
                        </Marker>
                        <Circle
                            center={[currentUser.location.lat, currentUser.location.lng]}
                            radius={500}
                            pathOptions={{ color: '#8b5cf6', fillColor: '#8b5cf6', fillOpacity: 0.1 }}
                        />
                    </>
                )}

                {/* Other Users */}
                {otherUsers.map(user => (
                    <Marker key={user.id} position={[user.location.lat, user.location.lng]}>
                        <Popup>
                            <div className="text-sm font-bold text-gray-800">User {user.id.substr(0, 4)}</div>
                            <div className="text-xs text-gray-600">Active until {user.endTime.toLocaleTimeString()}</div>
                        </Popup>
                    </Marker>
                ))}
            </MapContainer>
        </div>
    );
};

export default MapView;
