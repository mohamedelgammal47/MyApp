import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getActiveSession } from '../lib/sessionRecovery';

export default function WindowUnloadGuard() {
  const loc = useLocation();

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Check if user is actively in a quiz/game
      const activeGameRoutes = [
        '/quiz', '/monthly-view', '/wheel', '/confidence', '/tug', '/castles', '/vault', '/daily-champion', '/formula3d',
        '/circle-connect', '/student-circles', '/queen-yara', '/champions-arena'
      ];
      
      const isInGame = activeGameRoutes.includes(loc.pathname);
      const hasActiveSession = !!getActiveSession();

      if (isInGame || hasActiveSession) {
        e.preventDefault();
        e.returnValue = 'هناك مسابقة قيد التشغيل حالياً، هل أنت متأكد من رغبتك في الخروج؟';
        return e.returnValue;
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [loc.pathname]);

  return null;
}
