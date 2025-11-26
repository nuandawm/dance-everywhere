import React, { useEffect, useState } from 'react';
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

// Component to center map on user
function MapUpdater({ center }) {
    const map = useMap();
    useEffect(() => {
        if (center) {
            map.flyTo(center, 15);
        }
    }, [center, map]);
    return null;
}

const MapView = ({ currentUser, otherUsers, onLocationSelect }) => {
    const [position, setPosition] = useState(null);

    useEffect(() => {
        if (currentUser) {
            setPosition([currentUser.location.lat, currentUser.location.lng]);
        } else if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition((pos) => {
                const newPos = [pos.coords.latitude, pos.coords.longitude];
                setPosition(newPos);
                if (onLocationSelect) onLocationSelect({ lat: newPos[0], lng: newPos[1] });
            });
        }
    }, [currentUser, onLocationSelect]);

    if (!position) return <div className="h-full w-full flex items-center justify-center text-white">Loading Map...</div>;

    return (
        <div className="h-full w-full rounded-xl overflow-hidden shadow-2xl border border-white/10">
            <MapContainer center={position} zoom={15} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    className="map-tiles"
                />
                <MapUpdater center={position} />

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
