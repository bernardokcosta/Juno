import type { ReactNode } from 'react';

export function Modal({
  isOpen,
  onClose,
  maxWidth = 'max-w-lg',
  mobileStyle,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  maxWidth?: string;
  mobileStyle?: 'sheet' | 'dialog';
  children: ReactNode;
}) {
  if (!isOpen) return null;
  const isSheet = mobileStyle === 'sheet';
  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm ${
        isSheet ? 'items-end p-0 sm:items-center sm:p-4' : 'items-center p-4'
      }`}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[88dvh] overflow-y-auto overscroll-contain bg-gradient-to-b from-[#151534]/95 to-[#0c0d22]/98 border border-white/15 shadow-[0_24px_64px_rgba(3,5,18,0.85),0_0_40px_rgba(124,108,246,0.16)] text-white ${
          isSheet
            ? 'rounded-t-3xl sm:rounded-2xl px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6'
            : 'rounded-2xl p-6'
        }`}
      >
        {isSheet && (
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        )}
        {children}
      </div>
    </div>
  );
}
