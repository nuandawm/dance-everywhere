import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, EyeOff, MapPin, Plus, Power, Radar, Shield } from 'lucide-react';
import {
    DANCE_STYLES,
    MAX_DANCE_STYLES,
    MAX_SPOT_NOTE_LENGTH,
    SKILL_LEVELS,
    getSkillLevelLabel,
} from '../../utils/danceOptions';

const MAX_SESSION_MS = 240 * 60 * 1000;
const LOW_TIME_THRESHOLD_MS = 5 * 60 * 1000;

function formatRange(meters) {
    if (meters >= 1000) {
        const km = meters / 1000;
        return `${Number.isInteger(km) ? km : km.toFixed(1)}km`;
    }
    return `${meters}m`;
}

function formatCountdown(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (hours > 0) {
        return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
}

const SessionControls = ({ currentUser, onStartSession, onExtendSession, onStopSession }) => {
    const [duration, setDuration] = useState(30); // minutes
    const [rangeMeters, setRangeMeters] = useState(500); // meters
    const [selectedStyles, setSelectedStyles] = useState([]);
    const [skillLevel, setSkillLevel] = useState('all');
    const [spotNote, setSpotNote] = useState('');
    const [isApproximateLocation, setIsApproximateLocation] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    const toggleStyle = (style) => {
        setSelectedStyles((prev) => {
            if (prev.includes(style)) {
                return prev.filter((item) => item !== style);
            }
            if (prev.length >= MAX_DANCE_STYLES) {
                return prev;
            }
            return [...prev, style];
        });
    };

    const endTimeMs = currentUser?.endTime ? new Date(currentUser.endTime).getTime() : null;

    useEffect(() => {
        if (!endTimeMs) return;

        const timer = setInterval(() => {
            setNow(Date.now());
        }, 1000);

        return () => clearInterval(timer);
    }, [endTimeMs]);

    if (currentUser) {
        const activeRange = currentUser.rangeMeters || 500;
        const endTimeDate = endTimeMs ? new Date(endTimeMs) : null;
        const endTimeLabel = endTimeDate
            ? endTimeDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : null;
        const remainingMs = endTimeMs ? Math.max(0, endTimeMs - now) : null;
        const isLowTime = remainingMs !== null && remainingMs <= LOW_TIME_THRESHOLD_MS;
        const isAtMaxDuration = remainingMs !== null && remainingMs >= MAX_SESSION_MS - 60000;

        return (
            <div className="bg-white/10 backdrop-blur-md p-6 rounded-2xl border border-violet-400/30 shadow-xl">
                <div className="flex items-center justify-between mb-3 gap-3">
                    <h2 className="text-xl font-bold text-white flex items-center gap-2 min-w-0">
                        <span className="w-3 h-3 bg-green-500 rounded-full animate-pulse shrink-0"></span>
                        <span className="truncate">
                            {currentUser.hostAvatar ? `${currentUser.hostAvatar} ` : ''}
                            {currentUser.hostName || 'Live Host Session'}
                        </span>
                    </h2>
                    {remainingMs !== null ? (
                        <div
                            aria-live="polite"
                            className={`px-3 py-1 rounded-full font-mono text-sm font-bold flex items-center gap-1.5 border ${
                                isLowTime
                                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                                    : 'bg-violet-500/20 text-violet-100 border-violet-400/30'
                            }`}
                        >
                            <Clock size={14} />
                            <span>{formatCountdown(remainingMs)}</span>
                        </div>
                    ) : (
                        <Clock className="text-white/60" size={20} />
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
                    <span className="px-2.5 py-1 rounded-full bg-violet-500/20 text-violet-200 border border-violet-400/30 flex items-center gap-1.5 font-medium">
                        <Radar size={12} />
                        Chat area: {formatRange(activeRange)}
                    </span>
                    {endTimeLabel && (
                        <span className="px-2.5 py-1 rounded-full bg-white/10 text-white/70 border border-white/10">
                            Active until {endTimeLabel}
                        </span>
                    )}
                    {currentUser.skillLevel && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/30 font-medium">
                            {getSkillLevelLabel(currentUser.skillLevel)}
                        </span>
                    )}
                    {currentUser.isApproximateLocation && (
                        <span className="px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 font-medium flex items-center gap-1">
                            <Shield size={11} />
                            Approximate area
                        </span>
                    )}
                    {onExtendSession && (
                        <div className="flex items-center gap-1.5 ml-auto">
                            <button
                                type="button"
                                disabled={isAtMaxDuration}
                                onClick={() => onExtendSession(15)}
                                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-violet-500/30 disabled:opacity-40 disabled:cursor-not-allowed text-white border border-white/20 font-medium flex items-center gap-1 transition-colors"
                            >
                                <Plus size={12} />
                                15m
                            </button>
                            <button
                                type="button"
                                disabled={isAtMaxDuration}
                                onClick={() => onExtendSession(30)}
                                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-violet-500/30 disabled:opacity-40 disabled:cursor-not-allowed text-white border border-white/20 font-medium flex items-center gap-1 transition-colors"
                            >
                                <Plus size={12} />
                                30m
                            </button>
                        </div>
                    )}
                </div>

                {(currentUser.danceStyles?.length > 0 || currentUser.spotNote) && (
                    <div className="mb-3 space-y-1.5">
                        {currentUser.danceStyles?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {currentUser.danceStyles.map((style) => (
                                    <span
                                        key={style}
                                        className="px-2 py-0.5 rounded-md bg-white/10 text-white/90 text-[11px] font-medium"
                                    >
                                        {style}
                                    </span>
                                ))}
                            </div>
                        )}
                        {currentUser.spotNote && (
                            <p className="text-xs text-white/75 italic">&ldquo;{currentUser.spotNote}&rdquo;</p>
                        )}
                    </div>
                )}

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

                <div>
                    <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-white/70">Dance styles (optional, up to {MAX_DANCE_STYLES})</span>
                        <span className="text-white/40">{selectedStyles.length}/{MAX_DANCE_STYLES}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {DANCE_STYLES.map((style) => {
                            const isSelected = selectedStyles.includes(style);
                            const isDisabled = !isSelected && selectedStyles.length >= MAX_DANCE_STYLES;
                            return (
                                <button
                                    key={style}
                                    type="button"
                                    disabled={isDisabled}
                                    onClick={() => toggleStyle(style)}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                                        isSelected
                                            ? 'bg-violet-600 text-white border-violet-400'
                                            : 'bg-white/5 text-white/70 border-white/15 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed'
                                    }`}
                                >
                                    {style}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div>
                    <span className="block text-xs text-white/70 mb-1.5">Skill level</span>
                    <div className="flex flex-wrap gap-1.5">
                        {SKILL_LEVELS.map((level) => (
                            <button
                                key={level.value}
                                type="button"
                                onClick={() => setSkillLevel(level.value)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                                    skillLevel === level.value
                                        ? 'bg-emerald-600/80 text-white border-emerald-400'
                                        : 'bg-white/5 text-white/70 border-white/15 hover:bg-white/10'
                                }`}
                            >
                                {level.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <label htmlFor="spot-note" className="block text-xs text-white/70 mb-1.5">
                        Spot note (optional)
                    </label>
                    <input
                        id="spot-note"
                        type="text"
                        maxLength={MAX_SPOT_NOTE_LENGTH}
                        value={spotNote}
                        onChange={(e) => setSpotNote(e.target.value)}
                        placeholder="e.g., By the fountain, portable speaker on"
                        className="w-full bg-black/25 text-white placeholder-white/30 rounded-xl py-2 px-3 text-xs border border-white/10 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                    />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 text-xs cursor-pointer">
                    <input
                        type="checkbox"
                        checked={isApproximateLocation}
                        onChange={(e) => setIsApproximateLocation(e.target.checked)}
                        className="mt-0.5 accent-violet-500"
                    />
                    <span className="space-y-0.5">
                        <span className="block font-semibold text-white/90 flex items-center gap-1.5">
                            <Shield size={13} className="text-cyan-300" />
                            Approximate area (hide exact pin)
                        </span>
                        <span className="block text-white/55">
                            Offsets your shared marker randomly so others see your general area instead of your exact spot.
                        </span>
                    </span>
                </label>

                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs leading-relaxed">
                    <AlertTriangle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                    <p>
                        <strong>Heads up:</strong> By starting a Host session and sharing your location, anyone in the area will be able to locate you on the map. Visitors who do not host remain hidden.
                    </p>
                </div>

                <button
                    onClick={() => onStartSession(duration, rangeMeters, {
                        danceStyles: selectedStyles,
                        skillLevel,
                        spotNote,
                        isApproximateLocation,
                    })}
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
