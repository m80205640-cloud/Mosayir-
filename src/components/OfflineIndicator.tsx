import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-18 md:bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl bg-amber-950 border border-amber-500/60 px-3.5 py-2 text-xs font-extrabold text-amber-200 shadow-lg">
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>وضع عدم الاتصال — يتم الحفظ محليًا على الجهاز</span>
    </div>
  );
};
