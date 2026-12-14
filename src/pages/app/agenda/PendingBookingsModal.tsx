import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { supabase } from "../../../integrations/supabase/client";
import { X, Clock, AlertCircle, CheckCircle, ArrowDownUp } from "lucide-react";
import { format } from "date-fns";
import { useState, useMemo } from "react";
import { useTheme } from "../../../contexts/ThemeContext";
import { useLockBodyScroll } from "../../../hooks/useLockBodyScroll";
import { formatBookingServicesLabel } from "../../../lib/bookingServices";

interface Props {
  tenantId: string;
  onClose: () => void;
  onBookingClick: (booking: any) => void;
}

export default function PendingBookingsModal({ tenantId, onClose, onBookingClick }: Props) {
  useLockBodyScroll(true);

  const { theme } = useTheme();
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const { data: bookings = [], isLoading } = useQuery({
    queryKey: ["forgotten-bookings", tenantId],
    queryFn: async () => {
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from("bookings")
        .select(`
          *,
          customer:customers(name, phone),
          professional:professionals(name, agenda_color),
          service:services(name, duration_minutes),
          booking_services(service_name, sort_order)
        `)
        .eq("tenant_id", tenantId)
        .in("status", ["pending", "confirmed", "arrived", "in_progress"])
        .lt("scheduled_at", now);
      if (error) throw error;
      return (data || []).filter((b: any) => {
        if (
          b.status === "pending" &&
          (b.payment_mode === "deposit" || b.payment_mode === "full") &&
          (!b.payment_status || b.payment_status === "pending")
        ) {
          return false;
        }
        return true;
      });
    }
  });

  const sortedBookings = useMemo(() => {
    return [...bookings].sort((a, b) => {
      const timeA = new Date(a.scheduled_at).getTime();
      const timeB = new Date(b.scheduled_at).getTime();
      return sortOrder === 'asc' ? timeA - timeB : timeB - timeA;
    });
  }, [bookings, sortOrder]);

  return createPortal(
    <div className="fixed inset-x-0 top-[calc(4rem+var(--app-safe-top,0px))] bottom-0 md:inset-0 z-[100] flex items-end md:items-center justify-center pt-6 md:p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in">
      <div className="w-full max-w-md rounded-t-[28px] md:rounded-3xl shadow-2xl flex flex-col h-full max-h-full md:h-auto md:max-h-[85dvh] overflow-hidden overscroll-contain animate-slide-up" style={{ background: theme.bg, border: `1px solid ${theme.border}` }}>
        <div className="flex items-center justify-between p-5 border-b shrink-0" style={{ borderColor: theme.border }}>
          <div>
            <h2 className="font-bold text-base flex items-center gap-2" style={{ color: theme.textPrimary }}>
              <AlertCircle className="w-4.5 h-4.5 text-amber-500" />
              Agendamentos esquecidos
            </h2>
            <p className="text-xs mt-1 opacity-75" style={{ color: theme.textMuted }}>Atendimentos do passado que ainda estão abertos</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center transition-colors hover:bg-black/5 cursor-pointer" style={{ color: theme.textSecondary }}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-4 flex justify-end shrink-0">
          <button 
            onClick={() => setSortOrder(s => s === 'asc' ? 'desc' : 'asc')}
            className="flex items-center gap-2 text-xs font-semibold transition-opacity opacity-70 hover:opacity-100" 
            style={{ color: theme.textSecondary }}
          >
            <ArrowDownUp className="w-3.5 h-3.5" />
            Ordenar: {sortOrder === 'desc' ? 'Mais recentes' : 'Mais antigos'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-2.5">
          {isLoading ? (
            <div className="flex justify-center p-8"><Clock className="w-6 h-6 animate-spin text-amber-500" /></div>
          ) : sortedBookings.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center mb-4">
                <CheckCircle className="w-6 h-6 text-green-500" />
              </div>
              <p className="font-semibold text-sm" style={{ color: theme.textPrimary }}>Tudo em dia!</p>
              <p className="text-xs mt-1 opacity-75" style={{ color: theme.textMuted }}>Nenhum agendamento pendente no passado.</p>
            </div>
          ) : (
            sortedBookings.map((b: any) => (
              <div 
                key={b.id}
                onClick={() => {
                  onBookingClick(b);
                }}
                className="p-4 rounded-2xl border cursor-pointer transition-colors hover:opacity-90"
                style={{ borderColor: theme.border, background: theme.cardBg }}
              >
                <div className="flex justify-between items-start mb-2.5">
                  <span className="text-xs font-bold px-2 py-0.5 rounded text-amber-500 bg-amber-500/10">
                    {format(new Date(b.scheduled_at), "dd/MM HH:mm")}
                  </span>
                  <span className="text-xs font-semibold opacity-80" style={{ color: theme.textSecondary }}>
                    {b.professional?.name}
                  </span>
                </div>
                <p className="font-semibold text-sm truncate" style={{ color: theme.textPrimary }}>
                  {b.customer?.name || "Cliente sem nome"}
                </p>
                <p className="text-xs mt-0.5 truncate opacity-75" style={{ color: theme.textMuted }}>
                  {formatBookingServicesLabel(b, b.service?.name || "Serviço")}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
