import { useEffect, useState } from 'react';
import { auth, AuthUser } from '../lib/auth';
import { Icon, Btn } from './ui';
import { BrandRobotIcon } from './BrandRobotIcon';

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => auth.getCurrentUser());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const unsub = auth.onAuthChange(setUser);
    return unsub;
  }, []);

  if (user && auth.isAuthenticated()) return <>{children}</>;

  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="max-w-md w-full surface rounded-3xl border border-[rgb(var(--c-border))] p-8 text-center animate-pop">
        <BrandRobotIcon variant="badge" className="w-24 h-24 mx-auto mb-4 rounded-2xl shadow-xl" />
        <h1 className="font-display text-2xl mb-2">مرحباً بك في مساعد مستر محمد الجمال</h1>
        <p className="text-[rgb(var(--c-muted))] mb-6">
          سجّل الدخول لحفظ دروسك واختباراتك وجلساتك بشكل دائم، متزامنة تلقائيا عبر أي جهاز تفتح منه — جوالك، تابلتك، أو الشاشة التفاعلية.
        </p>
        <Btn
          className="w-full"
          size="lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await auth.signIn('mohamedelgammal47@gmail.com', 'مستر محمد الجمال');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="LogIn" size={20} /> {busy ? 'جارٍ التسجيل...' : 'تسجيل الدخول للمتابعة'}
        </Btn>
      </div>
    </div>
  );
}
