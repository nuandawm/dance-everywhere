import React, { useState } from 'react';
import { AlertTriangle, Clock, EyeOff, MapPin, Power, Radar } from 'lucide-react';

function formatRange(meters) {
    if (meters >= 1000) {
        const km = meters / 1000;
        return `${Number.isInteger(km) ? km : km.toFixed(1)}km`;
    }
    return `${meters}m`;
}

const SessionControls = ({ currentUser, onStartSession, onStopSession }) => {
    const [duration, setDuration] = useState(30); // minutes
    const [rangeMeters, setRangeMeters] = useState(500); // meters

    if (currentUser) {
        const activeRange = currentUser.rangeMeters || 500;
        const endTimeLabel = currentUser.endTime
            ? currentUser.endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : null;

        return (
            <div className="bg-white/10 backdrop-blur-md p-6 rounded-2xl border border-violet-400/30 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <span className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></span>
                        Live Host Session
                    </h2>
                    <Clock className="text-white/60" size={20} />
                </div>

                <div className="flex flex-wrap gap-2 mb-3 text-xs">
                    <span className="px-2.5 py-1 rounded-full bg-violet-500/20 text-violet-200 border border-violet-400/30 flex items-center gap-1.5 font-medium">
                        <Radar size={12} />
                        Chat area: {formatRange(activeRange)}
                    </span>
                    {endTimeLabel && (
                        <span className="px-2.5 py-1 rounded-full bg-white/10 text-white/70 border border-white/10">
                            Active until {endTimeLabel}
                        </span>
                    )}
                </div>

                <div className="flex items-start gap-2.5 p-3 mb-4 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs leading-relaxed">
                    <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                    <p>
                        Location sharing is active. Anyone in the area can locate your session on the map until you stop sharing or it expires.
                    </p>
                </div>

                <button
                    onClick={onStopSession}
                    className="w-full py-3 bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/50 rounded-xl transition-all flex items-center justify-center gap-2 font-semibold"
                >
                    <Power size={18} />
                    Stop Sharing
                </button>
            </div>
        );
    }

    return (
        <div className="bg-white/10 backdrop-blur-md p-6 rounded-2xl border border-white/20 shadow-xl">
            <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-violet-500/20 rounded-lg text-violet-300">
                        <MapPin size={24} />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-white">Host a Session</h2>
                        <p className="text-white/50 text-xs">No login required — share a dance spot</p>
                    </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 text-xs font-medium flex items-center gap-1.5 shrink-0">
                    <EyeOff size={12} />
                    Visitor · Hidden
                </span>
            </div>

            <div className="space-y-4">
                <div>
                    <div className="flex justify-between text-sm mb-1.5">
                        <label className="text-white/70">Duration</label>
                        <span className="text-violet-300 font-bold">{duration}m</span>
                    </div>
                    <input
                        type="range"
                        min="15"
                        max="120"
                        step="15"
                        value={duration}
                        onChange={(e) => setDuration(parseInt(e.target.value, 10))}
                        className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-violet-500"
                    />
                    <div className="flex justify-between text-xs text-white/40 mt-1">
                        <span>15m</span>
                        <span>2h</span>
                    </div>
                </div>

                <div>
                    <div className="flex justify-between text-sm mb-1.5">
                        <label className="text-white/70">Session Range (chat area)</label>
                        <span className="text-violet-300 font-bold">{formatRange(rangeMeters)}</span>
                    </div>
                    <input
                        type="range"
                        min="50"
                        max="2000"
                        step="50"
                        value={rangeMeters}
                        onChange={(e) => setRangeMeters(parseInt(e.target.value, 10))}
                        className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-violet-500"
                    />
                    <div className="flex justify-between text-xs text-white/40 mt-1">
                        <span>50m</span>
                        <span>2km</span>
                    </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs leading-relaxed">
                    <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                    <p>
                        <strong>Heads up:</strong> By starting a Host session and sharing your location, anyone in the area will be able to locate you on the map. Visitors who do not host remain hidden.
                    </p>
                </div>

                <button
                    onClick={() => onStartSession(duration, rangeMeters)}
                    className="w-full py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl transition-all shadow-lg shadow-violet-900/20 font-semibold flex items-center justify-center gap-2"
                >
                    <MapPin size={18} />
                    Start Hosting &amp; Share Location
                </button>
            </div>
        </div>
    );
};

export default SessionControls;
