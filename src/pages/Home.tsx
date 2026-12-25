import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/ui';
import { prefetchRoute, prefetchCoreRoutes } from '../lib/prefetch';

const PORTAL_CIRCLES = [
  {
    to: '/generate',
    title: 'توليد الأسئلة الذكي',
    actionText: 'بدء التوليد الفوري',
    icon: 'WandSparkles',
    bgSolid: '#1D6FE8',
    rimSolid: '#1248A3',
    iconBoxBg: 'rgba(10, 25, 65, 0.24)',
  },
  {
    to: '/saved',
    title: 'مكتبة الاختبارات المحفوظة',
    actionText: 'فتح اختباراتك واللعب',
    icon: 'LibraryBig',
    bgSolid: '#059669',
    rimSolid: '#046C4E',
    iconBoxBg: 'rgba(4, 47, 36, 0.26)',
  },
  {
    to: '/monthly',
    title: 'الاختبارات الشهرية',
    actionText: 'بدء الاختبار الشهري',
    icon: 'FileCheck2',
    bgSolid: '#D9264B',
    rimSolid: '#991532',
    iconBoxBg: 'rgba(69, 5, 22, 0.26)',
  },
];

export default function Home() {
  const nav = useNavigate();

  useEffect(() => {
    prefetchCoreRoutes();
  }, []);

  return (
    <div className="h-full w-full relative overflow-hidden p-2 sm:p-3 lg:p-4 bg-[rgb(var(--color-bg))]">
      {/* Adaptive Single-Screen 3-Portal Stage (Auto-fits Portrait, Landscape & Smartboard with Zero Scroll) */}
      <div className="home-portal-stage h-full w-full max-w-[1640px] mx-auto">
        <div className="home-portal-grid">
          {PORTAL_CIRCLES.map((item, i) => (
            <button
              key={item.to}
              type="button"
              onPointerDown={() => prefetchRoute(item.to)}
              onClick={() => nav(item.to)}
              className={`home-portal-circle group relative rounded-full flex flex-col items-center justify-between p-[7%] text-center transition-transform duration-100 hover:scale-[1.03] active:scale-95 active:translate-y-1 cursor-pointer no-select touch-manipulation ${
                i === 2 ? 'home-portal-circle-last' : ''
              }`}
              style={{
                backgroundColor: item.bgSolid,
                border: '4px solid rgba(255, 255, 255, 0.24)',
                boxShadow: `0 clamp(7px, 2.6cqmin, 12px) 0 0 ${item.rimSolid}, 0 18px 30px rgba(0, 0, 0, 0.34)`,
              }}
            >
              <div className="absolute inset-[3%] rounded-full border border-white/20 pointer-events-none" />

              <div className="relative z-10 flex items-center justify-center shrink-0 pt-[2%]">
                <div
                  className="w-[22cqmin] h-[22cqmin] rounded-2xl flex items-center justify-center border-2 border-white/35 group-hover:scale-105 transition-transform duration-150"
                  style={{ backgroundColor: item.iconBoxBg }}
                >
                  <Icon
                    name={item.icon}
                    strokeWidth={2.3}
                    duotone
                    className="w-[56%] h-[56%] text-white"
                  />
                </div>
              </div>

              <div className="relative z-10 flex items-center justify-center px-[4%] my-auto">
                <h2
                  className="font-chunky text-white leading-[1.12] drop-shadow-[0_3px_0_rgba(0,0,0,0.28)]"
                  style={{ fontSize: 'clamp(1.15rem, 11.4cqmin, 3.25rem)' }}
                >
                  {item.title}
                </h2>
              </div>

              <div
                className="relative z-10 px-[8.5%] py-[3%] rounded-2xl bg-white text-slate-950 font-display font-black flex items-center justify-center gap-1.5 border-b-[3px] border-slate-300 group-hover:bg-amber-300 group-hover:border-amber-500 transition-colors duration-100 shrink-0 shadow-md mb-[1.5%]"
                style={{ fontSize: 'clamp(0.68rem, 4.4cqmin, 1.12rem)' }}
              >
                <span>{item.actionText}</span>
                <Icon
                  name="ArrowLeft"
                  strokeWidth={2.6}
                  className="w-[4.5cqmin] h-[4.5cqmin] transition-transform duration-100 group-hover:-translate-x-1 shrink-0"
                />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
