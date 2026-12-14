import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  footer?: React.ReactNode;
}

export function Modal({ isOpen, onClose, title, subtitle, children, maxWidth = 'xl', footer }: ModalProps) {
  const { theme } = useTheme();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handler);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handler);
      document.body.style.overflow = 'auto';
    };
  }, [isOpen, onClose]);

  const maxWidthClass = {
    'sm': 'max-w-sm',
    'md': 'max-w-md',
    'lg': 'max-w-lg',
    'xl': 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl',
  }[maxWidth];

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 sm:p-6 pb-6 pt-16">
          {/* Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 backdrop-blur-md"
            style={{ background: 'var(--glass-overlay-scrim, rgba(15, 23, 42, 0.26))' }}
          />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className={`relative w-full ${maxWidthClass} rounded-[30px] flex flex-col overflow-hidden max-h-[85dvh] sm:max-h-[85vh] mt-auto sm:mt-0`}
            style={{
              background: 'var(--glass-surface-strong, var(--theme-card-bg))',
              backdropFilter: 'var(--glass-backdrop-strong, saturate(195%) blur(30px) brightness(1.06))',
              WebkitBackdropFilter: 'var(--glass-backdrop-strong, saturate(195%) blur(30px) brightness(1.06))',
              border: '1px solid var(--glass-border, var(--theme-border))',
              boxShadow: 'var(--glass-specular), var(--glass-shadow-float)',
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between p-6 pb-4 shrink-0 border-b"
              style={{ borderColor: 'var(--glass-border-subtle, var(--theme-border))' }}
            >
              <div>
                <h2 className="font-serif text-2xl font-bold" style={{ color: theme.textPrimary }}>{title}</h2>
                {subtitle && <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>{subtitle}</p>}
              </div>
              <button
                onClick={onClose}
                className="w-9 h-9 rounded-full flex items-center justify-center transition-all hover:opacity-80 active:scale-95 shrink-0 ml-4 cursor-pointer"
                style={{
                  color: theme.textSecondary,
                  background: 'var(--glass-pill-bg, var(--theme-input-bg))',
                  border: '1px solid var(--glass-border-subtle, var(--theme-border))',
                }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-y-auto scrollbar-none p-6">
              {children}
            </div>

            {/* Footer Fixo */}
            {footer && (
              <div
                className="p-4 sm:p-6 border-t shrink-0 flex items-center justify-end gap-3"
                style={{
                  borderColor: 'var(--glass-border-subtle, var(--theme-border))',
                  background: 'var(--glass-surface-subtle, transparent)',
                }}
              >
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

