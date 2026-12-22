import React, { useState, useEffect, useRef } from 'react';
import { Send, Lock, AlertCircle, Flag, ShieldOff } from 'lucide-react';
import { getSkillLevelLabel } from '../../utils/danceOptions';

function formatRange(meters) {
    if (meters >= 1000) {
        const km = meters / 1000;
        return `${Number.isInteger(km) ? km : km.toFixed(1)}km`;
    }
    return `${meters}m`;
}

const AreaChat = ({
    eligibleSessions = [],
    selectedSessionId,
    onSelectSession,
    messages = [],
    onSendMessage,
    currentUserId,
    chatError,
    totalActiveHosts = 0,
    onBlockSession,
    onBlockSender,
    onReport,
}) => {
    const [inputText, setInputText] = useState('');
    const messagesEndRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSend = (e) => {
        e.preventDefault();
        if (inputText.trim() && selectedSessionId) {
            onSendMessage(inputText);
            setInputText('');
        }
    };

    if (eligibleSessions.length === 0) {
        return (
            <div className="h-full flex flex-col items-center justify-center text-white/40 p-8 text-center border border-white/10 rounded-2xl bg-white/5 backdrop-blur-sm">
                <Lock size={44} className="mb-4 opacity-60 text-violet-300" />
                <h3 className="text-lg font-semibold text-white/80 mb-2">Session Chat Locked</h3>
                <p className="text-sm max-w-xs">
                    Enter a host&apos;s session area on the Map to read and send messages — or start your own Host session.
                </p>
                {totalActiveHosts > 0 && (
                    <span className="mt-4 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-400/30 text-violet-200 text-xs font-medium">
                        {totalActiveHosts} active host {totalActiveHosts === 1 ? 'session' : 'sessions'} on the map
                    </span>
                )}
            </div>
        );
    }

    const selectedSession = eligibleSessions.find((session) => session.id === selectedSessionId) || null;

    return (
        <div className="h-full flex flex-col bg-white/10 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
            <div className="p-4 border-b border-white/10 bg-white/5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="text-white font-bold flex items-center gap-2">
                        <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                        Session Chat
                    </h3>
                    <div className="flex items-center gap-2">
                        {eligibleSessions.length > 1 && (
                            <span className="text-xs text-white/50">
                                {eligibleSessions.length} sessions in range
                            </span>
                        )}
                        {selectedSession && selectedSession.id !== currentUserId && (onBlockSession || onReport) && (
                            <div className="flex items-center gap-1">
                                {onBlockSession && (
                                    <button
                                        type="button"
                                        title="Block this Host session"
                                        aria-label="Block session"
                                        onClick={() => onBlockSession(selectedSession.id)}
                                        className="p-1 rounded-lg text-white/40 hover:text-red-300 hover:bg-white/10 transition-colors"
                                    >
                                        <ShieldOff size={13} />
                                    </button>
                                )}
                                {onReport && (
                                    <button
                                        type="button"
                                        title="Report this Host session"
                                        aria-label="Report session"
                                        onClick={() => onReport({
                                            targetType: 'session',
                                            targetId: selectedSession.id,
                                            sessionId: selectedSession.id,
                                            label: selectedSession.hostName || `Host ${selectedSession.id.slice(0, 4)}`,
                                        })}
                                        className="p-1 rounded-lg text-white/40 hover:text-amber-300 hover:bg-white/10 transition-colors"
                                    >
                                        <Flag size={13} />
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {selectedSession && (selectedSession.danceStyles?.length > 0 || selectedSession.spotNote || (selectedSession.skillLevel && selectedSession.skillLevel !== 'all')) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {selectedSession.danceStyles?.map((style) => (
                            <span
                                key={style}
                                className="px-2 py-0.5 rounded-md bg-violet-500/20 text-violet-100 border border-violet-400/25 font-medium"
                            >
                                {style}
                            </span>
                        ))}
                        {selectedSession.skillLevel && selectedSession.skillLevel !== 'all' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-200 border border-emerald-400/25 font-medium">
                                {getSkillLevelLabel(selectedSession.skillLevel)}
                            </span>
                        )}
                        {selectedSession.spotNote && (
                            <span className="text-white/60 italic truncate max-w-full">
                                &ldquo;{selectedSession.spotNote}&rdquo;
                            </span>
                        )}
                    </div>
                )}

                <div className="flex flex-wrap gap-2">
                    {eligibleSessions.map((session) => {
                        const isSelected = session.id === selectedSessionId;
                        const isOwnSession = session.id === currentUserId;
                        const displayName = isOwnSession
                            ? 'Your Session'
                            : `${session.hostAvatar ? `${session.hostAvatar} ` : ''}${session.hostName || `Host ${session.id.slice(0, 4)}`}`;
                        const label = isOwnSession
                            ? displayName
                            : `${displayName} (${formatRange(session.rangeMeters || 500)})`;

                        return (
                            <button
                                key={session.id}
                                type="button"
                                onClick={() => onSelectSession?.(session.id)}
                                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                    isSelected
                                        ? 'bg-violet-600 text-white border-violet-400'
                                        : 'bg-white/5 text-white/70 border-white/15 hover:bg-white/10 hover:text-white'
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {chatError && (
                <div className="mx-4 mt-3 flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs">
                    <AlertCircle size={14} className="text-amber-300 shrink-0" />
                    <span>{chatError}</span>
                </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                {messages.length === 0 ? (
                    <div className="text-center text-white/30 mt-10">
                        <p>No messages yet.</p>
                        <p className="text-xs">Say hello to people in this session!</p>
                    </div>
                ) : (
                    messages.map((msg) => (
                        <div
                            key={msg.id}
                            className={`flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}
                        >
                            <div
                                className={`max-w-[80%] p-3 rounded-2xl text-sm ${
                                    msg.isMe
                                        ? 'bg-violet-600 text-white rounded-tr-none'
                                        : 'bg-white/10 text-white rounded-tl-none border border-white/10'
                                }`}
                            >
                                {!msg.isMe && (
                                    <div className="flex items-center justify-between gap-3 mb-1">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            {msg.senderAvatar && (
                                                <span aria-hidden="true" className="text-sm leading-none">
                                                    {msg.senderAvatar}
                                                </span>
                                            )}
                                            <span className="text-xs text-violet-300 font-bold truncate">
                                                {msg.senderName}
                                            </span>
                                            {msg.isHostSender && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/30 text-violet-100 border border-violet-400/30 font-semibold uppercase tracking-wide">
                                                    Host
                                                </span>
                                            )}
                                        </div>
                                        {(onBlockSender || onReport) && (
                                            <div className="flex items-center gap-1 shrink-0">
                                                {onBlockSender && (
                                                    <button
                                                        type="button"
                                                        title="Block sender"
                                                        aria-label={`Block ${msg.senderName}`}
                                                        onClick={() => onBlockSender(msg.senderId)}
                                                        className="text-white/30 hover:text-red-300 transition-colors"
                                                    >
                                                        <ShieldOff size={12} />
                                                    </button>
                                                )}
                                                {onReport && (
                                                    <button
                                                        type="button"
                                                        title="Report message"
                                                        aria-label={`Report message from ${msg.senderName}`}
                                                        onClick={() => onReport({
                                                            targetType: 'message',
                                                            targetId: msg.id,
                                                            sessionId: msg.sessionId,
                                                            label: `${msg.senderName}: ${msg.text}`,
                                                        })}
                                                        className="text-white/30 hover:text-amber-300 transition-colors"
                                                    >
                                                        <Flag size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                                {msg.text}
                            </div>
                            <span className="text-[10px] text-white/30 mt-1 px-1">
                                {msg.timestamp
                                    ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                    : ''}
                            </span>
                        </div>
                    ))
                )}
                <div ref={messagesEndRef} />
            </div>

            <form onSubmit={handleSend} className="p-4 bg-white/5 border-t border-white/10">
                <div className="relative">
                    <input
                        type="text"
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        placeholder="Type a message..."
                        className="w-full bg-black/20 text-white placeholder-white/30 rounded-xl py-3 pl-4 pr-12 focus:outline-none focus:ring-2 focus:ring-violet-500/50 border border-white/5 transition-all"
                    />
                    <button
                        type="submit"
                        disabled={!inputText.trim() || !selectedSessionId}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-violet-600 text-white rounded-lg hover:bg-violet-500 disabled:opacity-50 disabled:hover:bg-violet-600 transition-colors"
                    >
                        <Send size={16} />
                    </button>
                </div>
            </form>
        </div>
    );
};

export default AreaChat;
