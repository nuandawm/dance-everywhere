import React, { useState, useEffect, useRef } from 'react';
import { Send, Ghost } from 'lucide-react';

const AreaChat = ({ messages, onSendMessage, isVisible }) => {
    const [inputText, setInputText] = useState('');
    const messagesEndRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSend = (e) => {
        e.preventDefault();
        if (inputText.trim()) {
            onSendMessage(inputText);
            setInputText('');
        }
    };

    if (!isVisible) {
        return (
            <div className="h-full flex flex-col items-center justify-center text-white/30 p-8 text-center border border-white/10 rounded-2xl bg-white/5 backdrop-blur-sm">
                <Ghost size={48} className="mb-4 opacity-50" />
                <h3 className="text-lg font-semibold mb-2">Area Chat Offline</h3>
                <p className="text-sm">Start a session to chat with people nearby.</p>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-[500px] bg-white/10 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
            <div className="p-4 border-b border-white/10 bg-white/5">
                <h3 className="text-white font-bold flex items-center gap-2">
                    <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                    Nearby Chat
                </h3>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                {messages.length === 0 ? (
                    <div className="text-center text-white/30 mt-10">
                        <p>No messages yet.</p>
                        <p className="text-xs">Say hello to people around you!</p>
                    </div>
                ) : (
                    messages.map((msg) => (
                        <div
                            key={msg.id}
                            className={`flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}
                        >
                            <div
                                className={`max-w-[80%] p-3 rounded-2xl text-sm ${msg.isMe
                                        ? 'bg-violet-600 text-white rounded-tr-none'
                                        : 'bg-white/10 text-white rounded-tl-none border border-white/10'
                                    }`}
                            >
                                {!msg.isMe && <div className="text-xs text-violet-300 mb-1 font-bold">{msg.senderName}</div>}
                                {msg.text}
                            </div>
                            <span className="text-[10px] text-white/30 mt-1 px-1">
                                {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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
                        disabled={!inputText.trim()}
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
