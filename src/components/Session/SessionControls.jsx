import React, { useState } from 'react';
import { Clock, MapPin, Power } from 'lucide-react';

const SessionControls = ({ isSessionActive, onStartSession, onStopSession }) => {
    const [duration, setDuration] = useState(30); // minutes

    if (isSessionActive) {
        return (
            <div className="bg-white/10 backdrop-blur-md p-6 rounded-2xl border border-white/20 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <span className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></span>
                        Live Session
                    </h2>
                    <Clock className="text-white/60" size={20} />
                </div>
                <p className="text-white/70 mb-6 text-sm">You are currently sharing your location with nearby users.</p>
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
            <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-violet-500/20 rounded-lg text-violet-300">
                    <MapPin size={24} />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-white">Start Sharing</h2>
                    <p className="text-white/50 text-xs">Become visible to others nearby</p>
                </div>
            </div>

            <div className="space-y-4">
                <div>
                    <label className="block text-white/70 text-sm mb-2">Duration (minutes)</label>
                    <input
                        type="range"
                        min="15"
                        max="120"
                        step="15"
                        value={duration}
                        onChange={(e) => setDuration(parseInt(e.target.value))}
                        className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-violet-500"
                    />
                    <div className="flex justify-between text-xs text-white/40 mt-1">
                        <span>15m</span>
                        <span className="text-violet-300 font-bold">{duration}m</span>
                        <span>2h</span>
                    </div>
                </div>

                <button
                    onClick={() => onStartSession(duration)}
                    className="w-full py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl transition-all shadow-lg shadow-violet-900/20 font-semibold flex items-center justify-center gap-2"
                >
                    <MapPin size={18} />
                    Share Location
                </button>
            </div>
        </div>
    );
};

export default SessionControls;
