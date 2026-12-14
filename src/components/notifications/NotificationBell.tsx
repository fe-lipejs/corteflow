import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Clock, Smartphone, CheckCircle2, Settings2, Loader2, AlertCircle, X } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../integrations/supabase/client';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { useLockBodyScroll } from '../../hooks/useLockBodyScroll';
import toast from 'react-hot-toast';

interface NotificationBellProps {
  align?: 'left' | 'right' | 'sidebar';
}

interface PanelPosition {
  isMobile: boolean;
  top: number;
  left: number;
}

export function NotificationBell({ align = 'right' }: NotificationBellProps = {}) {
  const [isOpen, setIsOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<PanelPosition>({
    isMobile: true,
    top: 76,
    left: 16,
  });
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const { theme } = useTheme();
  const { tenant, role, professionalProfile } = useAuth();
  const queryClient = useQueryClient();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();

  const isLightTheme = theme.id === 'elegant';

  useLockBodyScroll(isOpen);

  const {
    permission,
    isIOS,
    isInstalled,
    currentDeviceRecord,
    isCurrentDeviceActive,
    preferences,
    isSubscribing,
    subscribeCurrentDevice,
    toggleDeviceActive,
  } = usePushNotifications();

  const updatePanelPosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isMobile = vw < 640;
    const rect = triggerRef.current?.getBoundingClientRect();

    if (isMobile || !rect) {
      setPanelPos({ isMobile: true, top: 76, left: 16 });
      return;
    }

    const panelWidth = 384;
    let left = rect.right - panelWidth;
    let top = rect.bottom + 8;

    if (align === 'sidebar') {
      left = rect.right + 12;
      top = rect.top;
    } else if (align === 'left') {
      left = rect.left;
      top = rect.bottom + 8;
    }

    left = Math.max(16, Math.min(left, vw - panelWidth - 16));
    top = Math.max(16, Math.min(top, vh - 460));

    setPanelPos({ isMobile: false, top, left });
  }, [align]);

  useEffect(() => {
    if (!isOpen) return;
    updatePanelPosition();

    const handleResize = () => updatePanelPosition();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setActionFeedback(null);
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, updatePanelPosition]);

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications', tenant?.id, professionalProfile?.id],
    queryFn: async () => {
      if (!tenant?.id) return [];

      let query = supabase
        .from('notifications')
        .select('*')
        .eq('tenant_id', tenant.id);

      if (professionalProfile?.id) {
        query = query.or(`professional_id.eq.${professionalProfile.id},professional_id.is.null`);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) throw error;
      return data;
    },
    enabled: !!tenant?.id,
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAsReadMutation = useMutation({
    mutationFn: async () => {
      if (!tenant?.id) return;
      const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
      if (unreadIds.length === 0) return;

      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .in('id', unreadIds)
        .eq('tenant_id', tenant.id);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const handleClose = () => {
    setIsOpen(false);
    setActionFeedback(null);
  };

  const handleOpen = () => {
    const nextOpen = !isOpen;
    if (nextOpen) {
      updatePanelPosition();
    } else {
      setActionFeedback(null);
    }
    setIsOpen(nextOpen);
    if (nextOpen && unreadCount > 0) {
      markAsReadMutation.mutate();
    }
  };

  const handleQuickEnablePush = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setActionFeedback(null);
    try {
      if (currentDeviceRecord && !currentDeviceRecord.is_active && permission === 'granted') {
        await toggleDeviceActive({ deviceId: currentDeviceRecord.id, isActive: true });
        const msg = 'Notificações reativadas neste aparelho!';
        setActionFeedback({ type: 'success', message: msg });
        toast.success(msg);
        return;
      }
      await subscribeCurrentDevice();
      const msg = 'Pronto! Notificações ativadas no seu celular/aparelho.';
      setActionFeedback({ type: 'success', message: msg });
      toast.success(msg);
    } catch (err: any) {
      const errorMessage =
        err?.message ||
        (isIOS && !isInstalled
          ? 'No iPhone, adicione primeiro o app à Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra pelo ícone instalado.'
          : 'Não foi possível ativar as notificações neste navegador.');
      setActionFeedback({
        type: isIOS && !isInstalled ? 'info' : 'error',
        message: errorMessage,
      });
      toast.error(errorMessage, { duration: 5000 });
    }
  };

  const handleOpenSettings = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleClose();
    if (role === 'professional') {
      navigate('/admin/minha-area');
    } else {
      navigate('/admin/configuracoes?tab=notificacoes');
    }
  };

  const isPushFullyActiveHere = isCurrentDeviceActive && preferences.push_enabled !== false;

  const portalPanel =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120]"
            role="dialog"
            aria-modal="true"
            aria-label="Notificações"
            onClick={handleClose}
            style={{
              background: 'var(--glass-overlay-scrim, rgba(15, 23, 42, 0.24))',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed flex flex-col rounded-[26px] overflow-hidden animate-scale-in"
              style={{
                ...(panelPos.isMobile
                  ? {
                      top: 'calc(4.5rem + var(--app-safe-top, env(safe-area-inset-top, 0px)))',
                      left: '1rem',
                      right: '1rem',
                      maxHeight: 'calc(100dvh - 5.75rem - var(--app-safe-top, env(safe-area-inset-top, 0px)))',
                    }
                  : {
                      top: `${panelPos.top}px`,
                      left: `${panelPos.left}px`,
                      width: '384px',
                      maxHeight: 'calc(100dvh - 3rem)',
                    }),
                background: isLightTheme ? 'rgba(255, 255, 255, 0.94)' : 'rgba(18, 18, 24, 0.92)',
                backdropFilter: 'saturate(195%) blur(32px) brightness(1.04)',
                WebkitBackdropFilter: 'saturate(195%) blur(32px) brightness(1.04)',
                border: '1px solid var(--glass-border, var(--theme-border))',
                boxShadow: 'var(--glass-specular), var(--glass-shadow-float)',
              }}
            >
              <div
                className="px-4 py-3.5 border-b flex justify-between items-center shrink-0"
                style={{ borderColor: theme.border }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-semibold text-sm tracking-tight" style={{ color: theme.textPrimary }}>
                    Notificações
                  </h3>
                  {unreadCount > 0 && (
                    <span
                      className="text-xs font-medium px-2 py-0.5 rounded-full"
                      style={{ background: `${theme.accent}20`, color: theme.accent }}
                    >
                      {unreadCount} nova{unreadCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenSettings}
                    title="Configurações de notificações"
                    aria-label="Configurações de notificações"
                    className="p-1.5 rounded-lg transition-colors hover:opacity-80 cursor-pointer"
                    style={{ color: theme.textMuted }}
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    aria-label="Fechar notificações"
                    title="Fechar"
                    className="p-1.5 rounded-full transition-colors hover:bg-black/5 cursor-pointer"
                    style={{ color: theme.textSecondary }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Barra sucinta de ativação rápida de notificações no celular / app instalado */}
              <div
                className="px-4 py-2.5 border-b flex flex-col gap-2 shrink-0"
                style={{
                  borderColor: theme.border,
                  background: isPushFullyActiveHere ? 'rgba(16,185,129,0.08)' : `${theme.accent}12`,
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  {isPushFullyActiveHere ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                        <span className="text-xs font-medium truncate" style={{ color: theme.textPrimary }}>
                          Recebendo notificações no aparelho
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenSettings}
                        className="text-[11px] font-semibold flex-shrink-0 hover:underline cursor-pointer"
                        style={{ color: theme.accent }}
                      >
                        Configurar
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ background: `${theme.accent}20`, color: theme.accent }}
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold leading-tight truncate" style={{ color: theme.textPrimary }}>
                            Receber notificações no celular
                          </p>
                          <p className="text-[10px] leading-tight truncate mt-0.5" style={{ color: theme.textMuted }}>
                            {isIOS && !isInstalled
                              ? 'Requer app na Tela de Início (iPhone)'
                              : 'Alertas de agendamentos na tela e no app'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleQuickEnablePush}
                        disabled={isSubscribing}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 flex-shrink-0 transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        style={{ background: theme.accent, color: '#FFFFFF' }}
                      >
                        {isSubscribing ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Ativando</span>
                          </>
                        ) : (
                          <span>Ativar</span>
                        )}
                      </button>
                    </>
                  )}
                </div>

                {actionFeedback && (
                  <div
                    className="rounded-xl px-3 py-2 text-[11px] leading-snug flex items-start gap-2 border"
                    style={{
                      background:
                        actionFeedback.type === 'success'
                          ? 'rgba(16,185,129,0.12)'
                          : actionFeedback.type === 'info'
                            ? `${theme.accent}14`
                            : 'rgba(239,68,68,0.12)',
                      borderColor:
                        actionFeedback.type === 'success'
                          ? 'rgba(16,185,129,0.3)'
                          : actionFeedback.type === 'info'
                            ? `${theme.accent}35`
                            : 'rgba(239,68,68,0.3)',
                      color: theme.textPrimary,
                    }}
                  >
                    <AlertCircle
                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                      style={{
                        color:
                          actionFeedback.type === 'success'
                            ? '#10B981'
                            : actionFeedback.type === 'info'
                              ? theme.accent
                              : '#EF4444',
                      }}
                    />
                    <span className="flex-1">{actionFeedback.message}</span>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center" style={{ color: theme.textMuted }}>
                    <Bell className="w-8 h-8 mx-auto mb-2 opacity-20" />
                    <p className="text-sm">Nenhuma notificação</p>
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: theme.border }}>
                    {notifications.map((notif) => (
                      <div
                        key={notif.id}
                        className="p-4 transition-colors"
                        style={{
                          backgroundColor: !notif.is_read ? `${theme.accent}10` : 'transparent',
                        }}
                      >
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold mb-0.5" style={{ color: theme.textPrimary }}>
                              {notif.title}
                            </p>
                            <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                              {notif.description}
                            </p>

                            <div className="flex items-center gap-3 mt-2">
                              <span
                                className="text-[10px] flex items-center gap-1 opacity-75"
                                style={{ color: theme.textMuted }}
                              >
                                <Clock className="w-3 h-3" />
                                {formatDistanceToNow(new Date(notif.created_at), {
                                  addSuffix: true,
                                  locale: ptBR,
                                })}
                              </span>
                              {(notif.link || (notif as any).booking_id) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleClose();
                                    let targetLink = (notif.link || '/admin/agenda').replace(/^\/app\//, '/admin/');
                                    const bId = (notif as any).booking_id;
                                    if (bId && !targetLink.includes('bookingId=')) {
                                      const sep = targetLink.includes('?') ? '&' : '?';
                                      targetLink = `${targetLink}${sep}bookingId=${bId}`;
                                    }
                                    navigate(targetLink);
                                  }}
                                  className="text-[10px] font-semibold hover:underline cursor-pointer"
                                  style={{ color: theme.accent }}
                                >
                                  Ver detalhes
                                </button>
                              )}
                            </div>
                          </div>
                          {!notif.is_read && (
                            <div
                              className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0"
                              style={{ background: theme.accent }}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleOpen}
        aria-label="Abrir notificações"
        aria-expanded={isOpen}
        className="relative p-2 rounded-full transition-colors cursor-pointer hover:bg-black/5"
        style={{ color: theme.textMuted }}
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span
            className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full"
            style={{ background: theme.accent, boxShadow: `0 0 0 2px ${theme.bg}` }}
          />
        )}
      </button>

      {portalPanel}
    </div>
  );
}
