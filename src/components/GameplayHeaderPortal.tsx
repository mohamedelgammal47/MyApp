import React, { useLayoutEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const GAMEPLAY_HEADER_SLOT_ID = 'gameplay-question-slot';

const activeOwners = new Set<symbol>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('qm:gameplay-question-active', {
        detail: { active: activeOwners.size > 0 },
      })
    );
  }
}

export function registerGameplayHeaderOwner(owner: symbol) {
  if (!activeOwners.has(owner)) {
    activeOwners.add(owner);
    notifyListeners();
  }
}

export function unregisterGameplayHeaderOwner(owner: symbol) {
  if (activeOwners.delete(owner)) {
    notifyListeners();
  }
}

export function subscribeGameplayHeaderActive(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getGameplayHeaderActiveSnapshot() {
  return activeOwners.size > 0;
}

export function useGameplayHeaderActive() {
  return useSyncExternalStore(
    subscribeGameplayHeaderActive,
    getGameplayHeaderActiveSnapshot,
    () => false
  );
}

export function getGameplayHeaderSlot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.getElementById(GAMEPLAY_HEADER_SLOT_ID);
}

interface GameplayHeaderPortalProps {
  children: React.ReactNode;
  active?: boolean;
  fallback?: React.ReactNode;
}

/**
 * Renders compact gameplay chrome inside the top `<Header>` slot in place of
 * the quiz title. Uses a ref-counted owner registry so switching directly
 * between a game board portal and `<QuestionStage>` never flickers.
 */
export function GameplayHeaderPortal({
  children,
  active = true,
  fallback = null,
}: GameplayHeaderPortalProps) {
  const [slotEl, setSlotEl] = React.useState<HTMLElement | null>(() =>
    getGameplayHeaderSlot()
  );

  useLayoutEffect(() => {
    if (!active) {
      return;
    }
    const el = getGameplayHeaderSlot();
    setSlotEl(el);
    if (!el) return;

    const owner = Symbol('gameplay-header-owner');
    registerGameplayHeaderOwner(owner);
    return () => {
      unregisterGameplayHeaderOwner(owner);
    };
  }, [active]);

  if (!active) return null;
  if (!slotEl) {
    return <>{fallback}</>;
  }
  return createPortal(children, slotEl);
}
