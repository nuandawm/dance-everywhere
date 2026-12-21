import React, { useEffect } from 'react';
import { Bell, X } from 'lucide-react';

const NotificationToast = ({ notification, onClose, title = 'Nearby Host' }) => {
    useEffect(() => {
        if (notification) {
            const timer = setTimeout(() => {
                onClose();
            }, 5000);
            return () => clearTimeout(timer);
        }
    }, [notification, onClose]);

    if (!notification) return null;

    return (
        <div className="fixed top-6 right-6 z-[1000] animate-slide-in">
            <div className="bg-gray-900/90 backdrop-blur-xl border border-violet-500/30 text-white p-4 rounded-xl shadow-2xl flex items-start gap-4 max-w-sm">
                <div className="p-2 bg-violet-500/20 rounded-lg text-violet-400">
                    <Bell size={20} />
                </div>
                <div className="flex-1">
                    <h4 className="font-bold text-sm text-violet-200">{title}</h4>
                    <p className="text-sm text-white/80 mt-1">{notification}</p>
                </div>
                <button
                    onClick={onClose}
                    className="text-white/40 hover:text-white transition-colors"
                >
                    <X size={16} />
                </button>
            </div>
        </div>
    );
};

export default NotificationToast;
