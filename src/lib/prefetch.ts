type LoaderFn = () => Promise<any>;

export const routeLoaders: Record<string, LoaderFn> = {
  '/generate': () => import('../pages/Generate'),
  '/review': () => import('../pages/Review'),
  '/quiz': () => import('../pages/Quiz'),
  '/monthly-view': () => import('../pages/MonthlyView'),
  '/bank': () => import('../pages/Bank'),
  '/wheel': () => import('../pages/Wheel'),
  '/confidence': () => import('../pages/Confidence'),
  '/tug': () => import('../pages/Tug'),
  '/castles': () => import('../pages/Castles'),
  '/vault': () => import('../pages/Vault'),
  '/daily-champion': () => import('../pages/DailyChampion'),
  '/formula3d': () => import('../pages/Formula3D'),
  '/circle-connect': () => import('../pages/CircleConnect'),
  '/student-circles': () => import('../pages/StudentCircles'),
  '/queen-yara': () => import('../pages/QueenYara'),
  '/champions-arena': () => import('../pages/ChampionsArena'),
};

export const gameLoaders = routeLoaders;

const prefetched = new Set<string>();
let corePrefetched = false;
let settingsPrefetched = false;

export const loadSettingsModal = () => import('../components/SettingsModal');

export function prefetchSettings(): void {
  if (settingsPrefetched) return;
  settingsPrefetched = true;
  loadSettingsModal().catch(() => {
    settingsPrefetched = false;
  });
}

/**
 * Intent-only route prefetch (triggered on pointerDown / touchStart ~100ms before click).
 */
export function prefetchRoute(path: string): void {
  const loader = routeLoaders[path];
  if (!loader || prefetched.has(path)) return;
  prefetched.add(path);
  loader().catch(() => {
    prefetched.delete(path);
  });
}

/**
 * Silently pre-warms the most-visited lazy sections once the Home screen is idle
 * so tapping them opens in ~0ms without a loading spinner.
 */
export function prefetchCoreRoutes(): void {
  if (corePrefetched) return;
  corePrefetched = true;
  const run = () => {
    ['/generate', '/review', '/monthly-view', '/bank'].forEach(prefetchRoute);
  };
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    (window as any).requestIdleCallback(run, { timeout: 1500 });
  } else {
    setTimeout(run, 550);
  }
}
