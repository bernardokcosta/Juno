import type { ReactNode } from 'react';

export function Modal({
  isOpen,
  onClose,
  maxWidth = 'max-w-lg',
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  maxWidth?: string;
  mobileStyle?: string;
  children: ReactNode;
}) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={`w-full ${maxWidth} rounded-2xl p-5 bg-[#121024]/95 border border-white/10 shadow-2xl text-white`}>
        {children}
      </div>
    </div>
  );
}
