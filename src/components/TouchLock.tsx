import { useSettings } from '../store';

export default function TouchLock() {
  const { touchLocked } = useSettings();
  if (!touchLocked) return null;
  // Transparent touch-blocking shield with a subtle red inset border
  // with zero floating pills over questions or choices.
  return (
    <div
      className="fixed inset-0 z-[45] bg-transparent select-none ring-4 ring-inset ring-red-500/80"
      aria-label="اللمس مقفل"
    />
  );
}
