import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from './AuthContext';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Bell, X } from 'lucide-react';

interface RealtimeContextType {
  isConnected: boolean;
  status: 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR' | 'CONNECTING';
}

const RealtimeContext = createContext<RealtimeContextType>({
  isConnected: true,
  status: 'SUBSCRIBED',
});

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { tenantId: activeTenantId } = useAuth();
  const queryClient = useQueryClient();
  const [isConnected, setIsConnected] = useState(true);
  const [status, setStatus] = useState<'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR' | 'CONNECTING'>('CONNECTING');

  useEffect(() => {
    if (!activeTenantId) return;

    const tenantId = activeTenantId;

    // Supabase Channel setup
    const channel = supabase
      .channel(`tenant-${tenantId}`)
      // Escutar agendamentos
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings', filter: `tenant_id=eq.${tenantId}` },
        () => {
          // Invalidate all booking-related queries (agenda views)
          queryClient.invalidateQueries({ queryKey: ['bookings'] });
          // FIX #7: Invalidate the actual query keys used by Dashboard.tsx
          queryClient.invalidateQueries({ queryKey: ['dashboard_today_bookings'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard_recent_bookings'] });
          // Also invalidate customer history that shows in BookingDetailSheet
          queryClient.invalidateQueries({ queryKey: ['customer_history_bookings'] });
        }
      )
      // Escutar clientes
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'customers', filter: `tenant_id=eq.${tenantId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['customers'] });
          // FIX #7: Also update the dashboard new customers counter
          queryClient.invalidateQueries({ queryKey: ['dashboard_new_customers'] });
        }
      )
      // Escutar notificações
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `tenant_id=eq.${tenantId}` },
        async (payload) => {
          queryClient.invalidateQueries({ queryKey: ['notifications'] });

          const notif = payload.new as any;

          // Popup de notificação in-app com botão "X" explícito para fechar na hora
          toast.custom(
            (t) => (
              <div
                className={`w-[calc(100vw-2rem)] max-w-sm rounded-2xl shadow-2xl border px-4 py-3.5 flex items-start gap-3 transition-all ${
                  t.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
                }`}
                style={{
                  background: '#1E1E22',
                  color: '#FFFFFF',
                  borderColor: 'rgba(255, 255, 255, 0.14)',
                }}
              >
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  style={{ background: 'rgba(255, 255, 255, 0.1)' }}
                >
                  <Bell className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  {notif.title && (
                    <p className="text-[13px] font-bold leading-snug text-white break-words">
                      {notif.title}
                    </p>
                  )}
                  {notif.description && (
                    <p className="text-xs leading-relaxed text-zinc-300 mt-0.5 break-words">
                      {notif.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toast.dismiss(t.id);
                  }}
                  aria-label="Fechar notificação"
                  title="Fechar"
                  className="w-7 h-7 -mr-1 -mt-0.5 rounded-full flex items-center justify-center shrink-0 text-zinc-300 hover:text-white hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ),
            { duration: 6000 }
          );

          // Tocar som se ativado
          try {
            // Tenta pegar as config do cache
            let settings: any = queryClient.getQueryData(['notification_settings']);
            
            // Se não estiver no cache, busca no banco rapidamente
            if (!settings) {
              const { data } = await supabase
                .from('notification_settings')
                .select('sound_enabled')
                .eq('tenant_id', tenantId)
                .single();
              settings = data;
            }

            if (settings && settings.sound_enabled) {
              const audio = new Audio('/sounds/new-booking.mp3');
              audio.play().catch((e) => console.warn('Autoplay prevented:', e));
            }
          } catch (e) {
            console.error('Erro ao reproduzir som de notificação:', e);
          }
        }
      )
      .subscribe((evtStatus) => {
        setStatus(evtStatus as any);
        if (evtStatus === 'SUBSCRIBED') {
          setIsConnected(true);
          // Opcional: Re-invalidar tudo quando reconecta para garantir que não perdeu nada enquanto estava offline
          queryClient.invalidateQueries({ queryKey: ['bookings'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
          queryClient.invalidateQueries({ queryKey: ['notifications'] });
        } else if (evtStatus === 'CLOSED' || evtStatus === 'CHANNEL_ERROR' || evtStatus === 'TIMED_OUT') {
          setIsConnected(false);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeTenantId, queryClient]);

  // ─── Fallback por polling ──────────────────────────────────────────────────
  // Em redes que bloqueiam o WebSocket do Supabase (Realtime), a agenda deixaria de
  // atualizar sozinha. Enquanto o canal não estiver conectado, recarregamos os dados
  // críticos a cada 30s (via HTTP, que passa pelo proxy de contingência /sb).
  useEffect(() => {
    if (!activeTenantId || isConnected) return;

    const refreshCriticalData = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      queryClient.invalidateQueries({ queryKey: ['upcoming-center-bookings'] });
      queryClient.invalidateQueries({ queryKey: ['forgotten-bookings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_today_bookings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard_recent_bookings'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const interval = setInterval(refreshCriticalData, 30000);
    return () => clearInterval(interval);
  }, [activeTenantId, isConnected, queryClient]);

  return (
    <RealtimeContext.Provider value={{ isConnected, status }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export const useRealtime = () => useContext(RealtimeContext);

