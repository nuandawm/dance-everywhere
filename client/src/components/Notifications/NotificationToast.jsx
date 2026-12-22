import React, { useEffect } from 'react';
import { Bell, X } from 'lucide-react';

const NotificationToast = ({ notification, queueLength = 1, onClose, title = 'Nearby Host' }) => {
    const notificationId = typeof notification === 'object' && notification !== null
        ? notification.id
        : notification;
    const displayTitle = (typeof notification === 'object' && notification?.title) || title;
    const displayMessage = typeof notification === 'object' && notification !== null
        ? notification.message
        : notification;

    useEffect(() => {
        if (!notificationId) return;
        const timer = setTimeout(() => {
            onClose();
        }, 5000);
        return () => clearTimeout(timer);
    }, [notificationId, onClose]);

    if (!notification) return null;

    const extraCount = Math.max(0, queueLength - 1);

    return (
        <div className="fixed top-6 right-6 z-[1000] animate-slide-in">
            <div className="bg-gray-900/90 backdrop-blur-xl border border-violet-500/30 text-white p-4 rounded-xl shadow-2xl flex items-start gap-4 max-w-sm">
                <div className="p-2 bg-violet-500/20 rounded-lg text-violet-400">
                    <Bell size={20} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm text-violet-200">{displayTitle}</h4>
                        {extraCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/30 text-[10px] font-semibold text-violet-100">
                                +{extraCount} more
                            </span>
                        )}
                    </div>
                    <p className="text-sm text-white/80 mt-1">{displayMessage}</p>
                </div>
                <button
                    type="button"
                    aria-label="Dismiss notification"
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
