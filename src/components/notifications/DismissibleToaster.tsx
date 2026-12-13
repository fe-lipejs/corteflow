import toast, { Toaster, ToastBar, resolveValue } from 'react-hot-toast';
import { X } from 'lucide-react';

export function DismissibleToaster() {
  return (
    <Toaster
      position="top-center"
      containerStyle={{
        top: 'calc(var(--app-safe-top, 0px) + 14px)',
        zIndex: 99999,
      }}
    >
      {(t) => {
        if (t.type === 'custom') {
          return <>{resolveValue(t.message, t)}</>;
        }

        return (
          <ToastBar
            toast={t}
            style={{
              ...t.style,
              maxWidth: '420px',
              padding: '10px 12px',
              borderRadius: '16px',
            }}
          >
            {({ icon, message }) => (
              <div className="flex items-center gap-2.5 w-full">
                {icon && <div className="shrink-0 flex items-center">{icon}</div>}
                <div className="flex-1 min-w-0 text-left text-[13px] leading-snug whitespace-pre-line break-words [&>*]:!m-0 [&>*]:!justify-start">
                  {message}
                </div>
                {t.type !== 'loading' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toast.dismiss(t.id);
                    }}
                    aria-label="Fechar notificação"
                    title="Fechar"
                    className="shrink-0 w-7 h-7 -mr-1 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/10 transition-all cursor-pointer"
                    style={{ color: 'currentColor' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </ToastBar>
        );
      }}
    </Toaster>
  );
}
