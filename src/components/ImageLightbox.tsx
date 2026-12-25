import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './ui';

interface ImageLightboxProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ src, alt, onClose }) => {
  useEffect(() => {
    if (!src) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    const handleStepBack = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation?.();
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('qm:step-back', handleStepBack, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('qm:step-back', handleStepBack, true);
    };
  }, [src, onClose]);

  if (!src || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'تكبير الصورة'}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4 sm:p-8 cursor-zoom-out select-none print:hidden"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="إغلاق الصورة"
        className="absolute top-4 left-4 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 flex items-center justify-center transition-colors cursor-pointer"
      >
        <Icon name="X" className="w-6 h-6" />
      </button>
      <img
        src={src}
        alt={alt || ''}
        className="max-w-full max-h-full object-contain rounded-2xl bg-white p-2 shadow-2xl"
      />
    </div>,
    document.body
  );
};
