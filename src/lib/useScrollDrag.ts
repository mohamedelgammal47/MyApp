import { useRef, useEffect } from 'react';

export function useScrollDrag<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let isDown = false;
    let startX = 0;
    let scrollStart = 0;
    let hasDragged = false;

    // Apply smooth touch scrolling styles
    el.style.touchAction = 'pan-x';
    (el.style as any).WebkitOverflowScrolling = 'touch';

    const onPointerMove = (e: PointerEvent) => {
      if (!isDown) return;
      const walk = e.clientX - startX;
      if (Math.abs(walk) > 10) {
        hasDragged = true;
        el.style.cursor = 'grabbing';
        el.style.userSelect = 'none';
      }
      if (hasDragged) {
        el.scrollLeft = scrollStart - walk;
      }
    };

    const detachDragListeners = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    const onPointerUp = () => {
      if (isDown) {
        isDown = false;
        detachDragListeners();
        el.style.cursor = '';
        el.style.removeProperty('user-select');

        // If the mouse user actually dragged, suppress the click on whatever child was under the cursor
        if (hasDragged) {
          const captureClick = (clickEvent: MouseEvent) => {
            clickEvent.stopPropagation();
            clickEvent.preventDefault();
            window.removeEventListener('click', captureClick, true);
          };
          window.addEventListener('click', captureClick, true);
          window.setTimeout(() => {
            window.removeEventListener('click', captureClick, true);
          }, 80);
        }
      }
      hasDragged = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      // Touch & pen rely on native overflow-x momentum scrolling so icon taps are never swallowed
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (el.scrollWidth <= el.clientWidth + 2) return;
      isDown = true;
      hasDragged = false;
      startX = e.clientX;
      scrollStart = el.scrollLeft;
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    };

    // Mouse wheel horizontal scroll support
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY !== 0 && !e.shiftKey) {
        if (el.scrollWidth > el.clientWidth) {
          el.scrollLeft += e.deltaY;
        }
      }
    };

    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      detachDragListeners();
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  return ref;
}

