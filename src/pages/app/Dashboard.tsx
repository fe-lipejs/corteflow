import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getTenantPublicUrl } from '../../lib/tenantUrl';
import { supabase } from '../../integrations/supabase/client';
import { Calendar, DollarSign, UserPlus, Clock, ArrowUpRight, ArrowRight, Loader2, CheckCircle, Check } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useQuery } from '@tanstack/react-query';
import { addDays, startOfDay, endOfDay, format, isToday, isTomorrow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

import { useProfessionals } from '../../hooks/useProfessionals';
import { useServices } from '../../hooks/useServices';
import {
  useCreateBooking,
  useConfirmBooking,
  useBookingsRealtime,
  useUpdateBookingStatus,
  useDeleteBooking,
  useUpdateBooking,
} from '../../hooks/useBookings';
import { getBookingConfirmationInfo } from '../../lib/bookingConfirmation';
import { formatBookingServicesLabel } from '../../lib/bookingServices';
import { resolveEffectiveBusinessHoursForDate } from '../../lib/availability';
import { useTenantAvailabilityMeta } from '../../hooks/useBookingHorizon';
import { BookingMetaIcons, WhatsAppSvgIcon } from './agenda/BookingMetaIcons';
import BookingConfirmationModal from './agenda/BookingConfirmationModal';
import BookingModal from './agenda/BookingModal';
import EditBookingModal from './agenda/EditBookingModal';
import BookingDetailSheet from './agenda/BookingDetailSheet';
import KpiListModal from './agenda/KpiListModal';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { usePermissionEngine } from '../../hooks/usePermissionEngine';
import { UpgradeModal } from '../../components/UpgradeModal';
import toast from 'react-hot-toast';

function isValidConfirmedOrLocalBooking(b: any): boolean {
  if (!b) return false;
  if (b.status === 'canceled' || b.status === 'no_show') return false;
  if (
    b.status === 'pending' &&
    (b.payment_mode === 'deposit' || b.payment_mode === 'full') &&
    (!b.payment_status || b.payment_status === 'pending')
  ) {
    return false;
  }
  return true;
}

export default function Dashboard() {
  const { profile, tenant, professionalProfile } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const engine = usePermissionEngine();
  const tenantId = tenant?.id ?? '';
  const firstName = profile?.full_name?.split(' ')[0] || 'Dono';

  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<any>(null);
  const [bookingToConfirm, setBookingToConfirm] = useState<any>(null);
  const [editingBooking, setEditingBooking] = useState<any>(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState<string | null>(null);
  const [pendingConfirmModalOpen, setPendingConfirmModalOpen] = useState(false);
  const confirmBooking = useConfirmBooking(tenantId);
  const updateStatus = useUpdateBookingStatus(tenantId);
  const updateBooking = useUpdateBooking(tenantId);
  const deleteBooking = useDeleteBooking(tenantId);

  const executeConfirmBooking = async (id: string) => {
    const nowIso = new Date().toISOString();
    await confirmBooking.mutateAsync({ id });
    if (selectedBooking?.id === id) {
      setSelectedBooking((prev: any) =>
        prev
          ? {
            ...prev,
            confirmation_status: 'confirmed',
            confirmed_at: nowIso,
            status: prev.status === 'pending' ? 'confirmed' : prev.status,
          }
          : null
      );
    }
    toast.success('Agendamento confirmado!');
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  };

  const todayStart = startOfDay(new Date()).toISOString();
  const todayEnd = endOfDay(new Date()).toISOString();
  const futureWeekEnd = endOfDay(addDays(new Date(), 6)).toISOString();

  // 1. Fetch Today's Bookings (with both singular aliases for BookingDetailSheet and plural fallbacks)
  const { data: rawTodayBookings = [], isLoading: isLoadingToday } = useQuery({
    queryKey: ['bookings', tenantId, 'dashboard_today'],
    queryFn: async () => {
      let query = supabase
        .from('bookings')
        .select(`
          *,
          customer:customers ( id, name, phone, email, segment ),
          professional:professionals ( id, name, agenda_color, photo_url ),
          service:services ( id, name, duration_minutes, buffer_minutes, color, price ),
          booking_services ( id, service_id, service_name, price, home_price_extra, duration_minutes, buffer_minutes, sort_order, is_primary )
        `)
        .eq('tenant_id', tenantId)
        .gte('scheduled_at', todayStart)
        .lte('scheduled_at', todayEnd)
        .order('scheduled_at', { ascending: true });

      if (profile?.role === 'professional' && professionalProfile?.id) {
        query = query.eq('professional_id', professionalProfile.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []).filter(isValidConfirmedOrLocalBooking);
    },
    enabled: !!tenantId,
  });

  // 1.5 Fetch Upcoming Bookings (inclusive de dias anteriores em aberto e futuros cronologicamente)
  const pastLookback = startOfDay(addDays(new Date(), -30)).toISOString();
  const { data: rawUpcomingBookings = [], isLoading: isLoadingUpcoming } = useQuery({
    queryKey: ['bookings', tenantId, 'dashboard_upcoming'],
    queryFn: async () => {
      let query = supabase
        .from('bookings')
        .select(`
          *,
          customer:customers ( id, name, phone, email, segment ),
          professional:professionals ( id, name, agenda_color, photo_url ),
          service:services ( id, name, duration_minutes, buffer_minutes, color, price ),
          booking_services ( id, service_id, service_name, price, home_price_extra, duration_minutes, buffer_minutes, sort_order, is_primary )
        `)
        .eq('tenant_id', tenantId)
        .gte('scheduled_at', pastLookback)
        .not('status', 'in', '(canceled,no_show)')
        .order('scheduled_at', { ascending: true })
        .limit(60);

      if (profile?.role === 'professional' && professionalProfile?.id) {
        query = query.eq('professional_id', professionalProfile.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []).filter(isValidConfirmedOrLocalBooking);
    },
    enabled: !!tenantId,
  });

  // 2. Fetch Recent & Future Bookings (for charts and top services)
  const past30DaysStart = startOfDay(addDays(new Date(), -30)).toISOString();
  const { data: recentBookings = [], isLoading: isLoadingFuture } = useQuery({
    queryKey: ['bookings', tenantId, 'dashboard_recent'],
    queryFn: async () => {
      let query = supabase
        .from('bookings')
        .select(`
          id, scheduled_at, amount_total, status, payment_mode, payment_status,
          service:services ( name ),
          booking_services ( service_name, price, home_price_extra, sort_order )
        `)
        .eq('tenant_id', tenantId)
        .gte('scheduled_at', past30DaysStart)
        .lte('scheduled_at', futureWeekEnd);

      if (profile?.role === 'professional' && professionalProfile?.id) {
        query = query.eq('professional_id', professionalProfile.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []).filter(isValidConfirmedOrLocalBooking);
    },
    enabled: !!tenantId,
  });

  // 3. Fetch new customers this week (created in the last 7 days)
  const { data: newCustomersCount, isLoading: isLoadingCustomers } = useQuery({
    queryKey: ['dashboard_new_customers', tenantId],
    queryFn: async () => {
      const pastWeekStart = startOfDay(addDays(new Date(), -7)).toISOString();
      const { count, error } = await supabase
        .from('customers')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .gte('created_at', pastWeekStart)
        .lte('created_at', todayEnd);
      if (error) throw error;
      return count || 0;
    },
    enabled: !!tenantId,
  });

  // 4. Fetch business hours (to calculate occupancy)
  const { data: businessHours = [] } = useQuery({
    queryKey: ['dashboard_business_hours', tenantId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_hours')
        .select('*')
        .eq('tenant_id', tenantId);
      if (error) throw error;
      return data || [];
    },
    enabled: !!tenantId,
  });

  // 5. Fetch tenant settings (logo_url)
  const { data: tenantSettings } = useQuery({
    queryKey: ['dashboard_tenant_settings', tenantId],
    queryFn: async () => {
      const { data } = await supabase
        .from('tenant_settings')
        .select('logo_url')
        .eq('tenant_id', tenantId)
        .maybeSingle();
      return data;
    },
    enabled: !!tenantId,
  });

  const { data: professionals = [] } = useProfessionals(tenantId || null);
  const { data: services = [] } = useServices(tenantId || null);
  const { data: availabilityMeta } = useTenantAvailabilityMeta(tenantId || null);
  const createBooking = useCreateBooking(tenantId || '');

  // Enable Real-time updates for the dashboard!
  useBookingsRealtime(tenantId || null);

  const loading = isLoadingToday || isLoadingFuture || isLoadingCustomers || isLoadingUpcoming;

  const todayBookings = rawTodayBookings;
  const upcomingBookings = rawUpcomingBookings;

  // Total revenue today - count confirmed/in_progress/arrived/completed
  const validTodayBookings = todayBookings.filter(
    b => b.status === 'confirmed' || b.status === 'completed' || b.status === 'in_progress' || b.status === 'arrived'
  );
  const totalRevenueToday = validTodayBookings.reduce((sum, b) => sum + (b.amount_total || 0), 0);

  let occupancy = '0%';
  const todayHours = resolveEffectiveBusinessHoursForDate(
    new Date(),
    businessHours,
    availabilityMeta?.specialBusinessHours ?? []
  );
  const activeProsCount = Math.max(1, professionals.filter(p => p.active !== false && (!p.status || p.status === 'active')).length);

  if (todayBookings.length === 0) {
    occupancy = '0%';
  } else if (todayHours && todayHours.is_open && todayHours.open_time && todayHours.close_time) {
    const [sh, sm] = todayHours.open_time.split(':').map(Number);
    const [eh, em] = todayHours.close_time.split(':').map(Number);
    let totalMinutesOpen = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
    if (todayHours.lunch_start && todayHours.lunch_end) {
      const [lsh, lsm] = todayHours.lunch_start.split(':').map(Number);
      const [leh, lem] = todayHours.lunch_end.split(':').map(Number);
      const lunchMinutes = (leh * 60 + (lem || 0)) - (lsh * 60 + (lsm || 0));
      if (lunchMinutes > 0 && lunchMinutes < totalMinutesOpen) {
        totalMinutesOpen -= lunchMinutes;
      }
    }
    totalMinutesOpen = Math.max(60, totalMinutesOpen);

    const totalBookedMinutes = todayBookings.reduce((sum, b) => {
      return sum + (b.duration_minutes || b.service?.duration_minutes || 30);
    }, 0);

    const availableMinutes = totalMinutesOpen * activeProsCount;
    const occ = Math.round((totalBookedMinutes / availableMinutes) * 100);
    occupancy = `${Math.min(occ, 100)}%`;
  }

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  const formatTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  const kpis = [
    {
      label: 'Agendamentos hoje',
      value: todayBookings.length.toString(),
      sub: 'hoje',
      icon: Calendar,
      dark: true,
    },
    {
      label: 'Faturamento do dia',
      value: formatCurrency(totalRevenueToday),
      sub: 'previsto hoje',
      icon: DollarSign,
      dark: false,
    },
    {
      label: 'Ocupação',
      value: occupancy,
      sub: 'hoje',
      icon: Clock,
      dark: false,
    },
    {
      label: 'Novos clientes',
      value: newCustomersCount === 0 ? 'Nenhum' : (newCustomersCount !== undefined ? newCustomersCount.toString() : '...'),
      sub: 'últimos 7 dias',
      icon: UserPlus,
      dark: false,
    },
  ];

  // Gráfico da semana (Previsão)
  const confirmedRecentBookings = recentBookings.filter(
    b => b.status === 'confirmed' || b.status === 'completed' || b.status === 'in_progress' || b.status === 'arrived'
  );
  const futureRevenue = confirmedRecentBookings
    .filter(b => new Date(b.scheduled_at) >= startOfDay(new Date()))
    .reduce((sum, b) => sum + (b.amount_total || 0), 0);

  const next7Days = Array.from({ length: 7 }).map((_, i) => addDays(new Date(), i));
  const weekDays = next7Days.map(d => format(d, 'E', { locale: ptBR }).charAt(0).toUpperCase());

  const dailyFutureRevenues = next7Days.map(day => {
    const dayStart = startOfDay(day).getTime();
    const dayEnd = endOfDay(day).getTime();
    return confirmedRecentBookings
      .filter(b => {
        const d = new Date(b.scheduled_at).getTime();
        return d >= dayStart && d <= dayEnd;
      })
      .reduce((sum, b) => sum + (b.amount_total || 0), 0);
  });

  const maxFutureRevenue = Math.max(...dailyFutureRevenues, 1);
  const futureWeekHeights = dailyFutureRevenues.map(r => (r / maxFutureRevenue) * 100);

  // Top Serviços
  const servicesStats: Record<string, { count: number; revenue: number }> = {};
  confirmedRecentBookings.forEach((b: any) => {
    const bsList = Array.isArray(b.booking_services) ? b.booking_services : [];
    if (bsList.length > 0) {
      bsList.forEach((item: any) => {
        const name = item?.service_name;
        if (!name) return;
        if (!servicesStats[name]) {
          servicesStats[name] = { count: 0, revenue: 0 };
        }
        servicesStats[name].count += 1;
        servicesStats[name].revenue += Number(item.price || 0) + Number(item.home_price_extra || 0);
      });
      return;
    }

    const serviceData = b.service as any;
    const serviceName = Array.isArray(serviceData) ? serviceData[0]?.name : serviceData?.name;

    if (serviceName) {
      if (!servicesStats[serviceName]) {
        servicesStats[serviceName] = { count: 0, revenue: 0 };
      }
      servicesStats[serviceName].count += 1;
      servicesStats[serviceName].revenue += (b.amount_total || 0);
    }
  });

  const topServices = Object.entries(servicesStats)
    .sort((a, b) => b[1].count - a[1].count || b[1].revenue - a[1].revenue)
    .slice(0, 3)
    .map(([name, stats]) => ({
      name,
      count: stats.count,
      revenue: stats.revenue
    }));

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: theme.accent }} />
      </div>
    );
  }

  if (!profile) return null;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Header com Saudação e Foto/Logo Clicável */}
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/app/configuracoes')}
            className="cursor-pointer group flex-shrink-0 relative focus:outline-none transition-transform hover:scale-105 active:scale-95"
            title="Configurações do Salão"
          >
            {tenantSettings?.logo_url ? (
              <img
                src={tenantSettings.logo_url}
                alt="Logo do Estabelecimento"
                className="w-14 h-14 md:w-16 md:h-16 rounded-2xl object-cover border shadow-sm group-hover:border-blue-400 transition-all"
                style={{ borderColor: theme.border }}
              />
            ) : (
              <div
                className="w-14 h-14 md:w-16 md:h-16 rounded-2xl flex items-center justify-center font-bold text-lg md:text-xl shadow-sm"
                style={{ background: theme.accent, color: theme.textInverse }}
              >
                {tenant?.name?.substring(0, 2).toUpperCase() || 'RF'}
              </div>
            )}
          </button>
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest mb-1" style={{ color: theme.textSecondary }}>Visão Geral</p>
            <h1 className="font-serif text-3xl md:text-4xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
              {getGreeting()}, <span style={{ color: theme.accent }}>{firstName}.</span>
            </h1>
            <p className="mt-1 text-sm" style={{ color: theme.textMuted }}>
              {todayBookings.length > 0
                ? `Você tem ${todayBookings.length} agendamento${todayBookings.length > 1 ? 's' : ''} hoje.`
                : 'Nenhum agendamento para hoje.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-1">
          <a
            href={tenant?.slug ? getTenantPublicUrl(tenant.slug) : '#'}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 px-4 py-2 font-medium text-sm rounded-xl transition-all"
            style={{ background: theme.bgHover, color: theme.textPrimary, border: `1px solid ${theme.border}` }}
          >
            <ArrowUpRight className="w-4 h-4" />
            Ver Minha Página
          </a>
          <button
            onClick={() => {
              if (!engine.hasPermission('agenda.criar')) {
                setShowUpgradeModal('agenda.criar');
                return;
              }
              setBookingModalOpen(true);
            }}
            className="btn-primary"
          >
            + Agendar
          </button>
        </div>
      </div>

      {/* Banner de Instalação do App para o Dono/Profissional acessar direto da tela inicial */}
      <PWAInstallButton
        storeName={tenant?.name || 'Raffros'}
        logoUrl={tenantSettings?.logo_url}
        accentColor={theme.accent}
        textColor={theme.textInverse || '#FFFFFF'}
        isDark={
          !(
            theme.bg?.toLowerCase().startsWith('#f') ||
            theme.bg?.toLowerCase().startsWith('#e') ||
            theme.bg?.toLowerCase() === '#ffffff'
          )
        }
        variant="banner"
      />

      {/* Onboarding Setup Guide for New Users */}
      {(services.length === 0 || professionals.length === 0) && (
        <div className="mb-8 p-6 md:p-8 rounded-3xl relative overflow-hidden" style={{ background: theme.sidebarBg, border: `1px solid ${theme.border}` }}>
          <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 bg-[#C9963B] opacity-[0.03] rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row gap-6 md:items-center justify-between">
            <div>
              <h2 className="text-xl md:text-2xl font-bold mb-2 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                <span className="text-2xl">👋</span> Bem-vindo ao seu novo sistema!
              </h2>
              <p className="text-sm max-w-2xl leading-relaxed" style={{ color: theme.textMuted }}>
                Seu estabelecimento está quase pronto. Para começar a receber agendamentos e ver os gráficos ganharem vida, configure os pilares do seu negócio.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8 relative z-10">
            <button
              onClick={() => navigate('/app/servicos')}
              className="flex items-center gap-4 p-4 rounded-xl text-left transition-all hover:scale-[1.02]"
              style={{ background: theme.bgHover, border: `1px solid ${theme.border}` }}
            >
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${services.length > 0 ? 'bg-green-500/20 text-green-500' : 'bg-[#C9963B]/20 text-[#C9963B]'}`}>
                {services.length > 0 ? <CheckCircle className="w-5 h-5" /> : <div className="w-2 h-2 rounded-full bg-current" />}
              </div>
              <div>
                <h3 className="font-bold text-sm" style={{ color: theme.textPrimary }}>Cadastrar Serviços</h3>
                <p className="text-xs" style={{ color: theme.textMuted }}>O que você vai oferecer? (Ex: Corte, Barba, Manicure)</p>
              </div>
            </button>

            <button
              onClick={() => navigate('/app/equipe')}
              className="flex items-center gap-4 p-4 rounded-xl text-left transition-all hover:scale-[1.02]"
              style={{ background: theme.bgHover, border: `1px solid ${theme.border}` }}
            >
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${professionals.length > 0 ? 'bg-green-500/20 text-green-500' : 'bg-[#C9963B]/20 text-[#C9963B]'}`}>
                {professionals.length > 0 ? <CheckCircle className="w-5 h-5" /> : <div className="w-2 h-2 rounded-full bg-current" />}
              </div>
              <div>
                <h3 className="font-bold text-sm" style={{ color: theme.textPrimary }}>Adicionar Profissionais</h3>
                <p className="text-xs" style={{ color: theme.textMuted }}>Quem vai atender os clientes?</p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 4 KPIs Principais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5 mb-5 md:mb-6">
        {kpis.map((k, i) => (
          <div key={i} className="glass-card p-4 md:p-6 relative overflow-hidden group">
            <div>
              <div className="flex justify-between items-start mb-2 md:mb-4">
                <span className="text-[10px] md:text-xs font-medium" style={{ color: theme.textSecondary }}>
                  {k.label}
                </span>
                <div className="w-7 h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: theme.accentMuted }}>
                  <k.icon className="w-3.5 h-3.5 md:w-4 md:h-4" style={{ color: theme.accent }} />
                </div>
              </div>
              <p className={`font-serif ${typeof k.value === 'string' && k.value.length > 8 ? 'text-[17px] md:text-2xl lg:text-3xl' : 'text-xl md:text-3xl lg:text-4xl'} font-bold mb-1 truncate`} style={{ color: theme.textPrimary }}>
                {k.value}
              </p>
            </div>
            <p className="text-[10px] md:text-xs font-medium" style={{ color: theme.accent }}>
              {k.sub}
            </p>
          </div>
        ))}
      </div>

      {/* Card Sucinto e Minimalista: Só exibe quando houver agendamentos que faltam confirmar */}
      {(() => {
        const pendingConfirmations = upcomingBookings.filter((item) => {
          const isFinished =
            item.status === 'completed' || item.status === 'canceled' || item.status === 'no_show';
          if (isFinished) return false;
          return getBookingConfirmationInfo(item).isPending;
        });

        const count = pendingConfirmations.length;
        if (count === 0) return null;

        return (
          <>
            <button
              type="button"
              onClick={() => setPendingConfirmModalOpen(true)}
              className="w-full glass-card px-4 py-3.5 sm:px-5 sm:py-4 mb-5 flex items-center justify-between gap-3 text-left transition-all hover:scale-[1.005] active:scale-[0.99] cursor-pointer"
              style={{
                borderColor: `color-mix(in srgb, ${theme.accent} 32%, ${theme.border})`,
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-serif font-bold text-base tabular-nums"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${theme.accent} 14%, transparent)`,
                    color: theme.accent,
                  }}
                >
                  {count}
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold truncate" style={{ color: theme.textPrimary }}>
                    {count === 1 ? '1 agendamento falta confirmar' : `${count} faltam confirmar`}
                  </p>
                  <p className="text-[11px] truncate" style={{ color: theme.textMuted }}>
                    Toque para abrir e confirmar os agendamentos pendentes
                  </p>
                </div>
              </div>

              <span
                className="inline-flex items-center gap-1 text-xs font-semibold shrink-0"
                style={{ color: theme.accent }}
              >
                <span>Ver</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            {pendingConfirmModalOpen && (
              <KpiListModal
                title="Faltam confirmar"
                subtitle={`${count} agendamento(s) aguardando sua confirmação`}
                icon={Clock}
                iconColor={theme.accent}
                bookings={pendingConfirmations}
                onClose={() => setPendingConfirmModalOpen(false)}
                onBookingClick={(b) => setSelectedBooking(b)}
              />
            )}
          </>
        );
      })()}

      {/* Bottom section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Agenda do dia */}
        <div className="lg:col-span-2 glass-card p-4 md:p-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <h3 className="font-bold text-lg" style={{ color: theme.textPrimary }}>Próximos agendamentos</h3>
              <p className="text-xs" style={{ color: theme.textMuted }}>Os seus próximos horários</p>
            </div>
            <button onClick={() => navigate('/app/agenda')} className="flex items-center gap-1 text-xs font-semibold cursor-pointer" style={{ color: theme.accent }}>
              Ver semana <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-4 max-h-[450px] sm:max-h-[580px] overflow-y-auto overscroll-contain pr-1 scrollbar-thin">
            {(() => {
              const proximosAgendamentos = upcomingBookings.filter(item => {
                const isPast = new Date(item.scheduled_at) < new Date();
                const isFinished = item.status === 'completed' || item.status === 'canceled' || item.status === 'no_show';
                if (isPast && isFinished) return false;
                return true;
              }).slice(0, 15);

              if (proximosAgendamentos.length === 0) {
                return (
                  <div className="empty-state py-8">
                    <div className="empty-state-icon">
                      <Calendar className="w-8 h-8" />
                    </div>
                    <p className="empty-state-title">Nenhum agendamento pendente</p>
                    <p className="empty-state-text">Você está livre pelo resto do dia.</p>
                  </div>
                );
              }

              const todayStartMs = startOfDay(new Date()).getTime();
              const nowMs = new Date().getTime();

              // Agrupar por data exatamente como na Central de Agendamentos (Padrão Apple)
              const groupMap = new Map<string, { key: string; title: string; subtitle?: string; isAlertGroup?: boolean; items: typeof proximosAgendamentos }>();

              for (const item of proximosAgendamentos) {
                const schedDate = new Date(item.scheduled_at);
                const schedMs = schedDate.getTime();
                const isPastDay = schedMs < todayStartMs;
                const isItemActiveAttendance = item.status === 'in_progress' || item.status === 'arrived';
                const isItemOverdueDay = isPastDay && !isItemActiveAttendance && item.status !== 'completed';

                let key: string;
                let title: string;
                let subtitle: string | undefined;
                let isAlertGroup = false;

                if (isPastDay) {
                  key = `past_${format(schedDate, 'yyyy-MM-dd')}`;
                  title = format(schedDate, "dd 'de' MMMM", { locale: ptBR });
                  subtitle = isItemOverdueDay ? 'Atrasado' : undefined;
                  isAlertGroup = isItemOverdueDay;
                } else if (isToday(schedDate)) {
                  key = `today_${format(schedDate, 'yyyy-MM-dd')}`;
                  title = 'Hoje';
                  subtitle = format(schedDate, "dd 'de' MMMM", { locale: ptBR });
                } else if (isTomorrow(schedDate)) {
                  key = `tomorrow_${format(schedDate, 'yyyy-MM-dd')}`;
                  title = 'Amanhã';
                  subtitle = format(schedDate, "dd 'de' MMMM", { locale: ptBR });
                } else {
                  key = `day_${format(schedDate, 'yyyy-MM-dd')}`;
                  title = format(schedDate, "EEEE, dd 'de' MMMM", { locale: ptBR });
                }

                if (!groupMap.has(key)) {
                  groupMap.set(key, { key, title, subtitle, isAlertGroup, items: [] });
                } else if (isItemOverdueDay) {
                  const existingGroup = groupMap.get(key)!;
                  existingGroup.isAlertGroup = true;
                  existingGroup.subtitle = 'Atrasado';
                }
                groupMap.get(key)!.items.push(item);
              }

              const groups = Array.from(groupMap.values());

              return groups.map((group) => (
                <div key={group.key} className="space-y-2">
                  {/* Header do Grupo Apple */}
                  <div className="flex items-center gap-2 px-1 pb-0.5">
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider capitalize"
                      style={{ color: group.isAlertGroup ? '#FF3B30' : theme.textSecondary }}
                    >
                      {group.title}
                    </span>
                    {group.subtitle && (
                      <span
                        className="text-[11px] font-medium opacity-65"
                        style={{ color: group.isAlertGroup ? '#FF3B30' : theme.textSecondary }}
                      >
                        · {group.subtitle}
                      </span>
                    )}
                  </div>

                  {/* Cards Padrão Apple 2026 */}
                  <div className="flex flex-col gap-2.5">
                    {group.items.map((item) => {
                      const customerName = item.customer?.name || item.customers?.name || 'Cliente';
                      const serviceName = formatBookingServicesLabel(item);
                      const proName = item.professional?.name || item.professionals?.name || 'Equipe';
                      const confInfo = getBookingConfirmationInfo(item);
                      const schedDate = new Date(item.scheduled_at);
                      const schedMs = schedDate.getTime();
                      const isPastDay = schedMs < todayStartMs;
                      const isPastTime = isToday(schedDate) && schedMs < nowMs;
                      const isInProgress = item.status === 'in_progress';
                      const isArrived = item.status === 'arrived';
                      const isActiveAttendance = isInProgress || isArrived;
                      const isOverdueDay = isPastDay && !isActiveAttendance && item.status !== 'completed';
                      const isOverdueTime = isPastTime && !isActiveAttendance && item.status !== 'completed';
                      const isOverdueSchedule = isOverdueDay || isOverdueTime;
                      const isPending = confInfo.isPending;

                      return (
                        <div
                          key={item.id}
                          onClick={() => setSelectedBooking(item)}
                          className="group flex flex-col gap-2 px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-2xl border transition-all cursor-pointer hover:bg-[var(--theme-bg-hover)] active:scale-[0.99] shadow-[0_2px_10px_rgba(0,0,0,0.02)]"
                          style={{
                            backgroundColor: isInProgress
                              ? 'rgba(139, 92, 246, 0.05)'
                              : isArrived
                                ? 'rgba(59, 130, 246, 0.04)'
                                : isOverdueDay
                                  ? 'rgba(239, 68, 68, 0.04)'
                                  : isOverdueTime
                                    ? 'rgba(239, 68, 68, 0.02)'
                                    : 'var(--theme-bg)',
                            borderColor: isInProgress
                              ? 'rgba(139, 92, 246, 0.40)'
                              : isArrived
                                ? 'rgba(59, 130, 246, 0.35)'
                                : isOverdueDay
                                  ? 'rgba(239, 68, 68, 0.45)'
                                  : isOverdueTime
                                    ? 'rgba(239, 68, 68, 0.25)'
                                    : isPending
                                      ? `color-mix(in srgb, ${theme.accent} 32%, transparent)`
                                      : theme.border,
                          }}
                        >
                          {/* Faixa 1: Horário + Data + Ícones na esquerda | WhatsApp + Preço na direita */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className="font-bold text-xs sm:text-sm tabular-nums leading-none tracking-tight"
                                  style={{ color: isOverdueSchedule ? '#EF4444' : theme.textPrimary }}
                                >
                                  {format(schedDate, 'HH:mm')}
                                </span>

                                {isInProgress ? (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0 animate-pulse"
                                    style={{ backgroundColor: '#8B5CF6' }}
                                    title="Em atendimento"
                                  />
                                ) : isArrived ? (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: '#3B82F6' }}
                                    title="Cliente chegou"
                                  />
                                ) : isOverdueSchedule ? (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: '#EF4444' }}
                                    title="Atrasado"
                                  />
                                ) : isPending ? (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: theme.accent }}
                                    title="Aguardando confirmação"
                                  />
                                ) : null}
                              </div>

                              <span
                                className="text-[11px] font-semibold uppercase tracking-wider opacity-65 tabular-nums shrink-0"
                                style={{ color: isOverdueSchedule ? '#EF4444' : theme.textSecondary }}
                              >
                                · {format(schedDate, 'dd MMM', { locale: ptBR })}
                              </span>

                              <BookingMetaIcons
                                origin={confInfo.origin}
                                originLabel={confInfo.originLabel}
                                paymentType={confInfo.paymentType}
                                paymentLabel={confInfo.paymentLabel}
                              />
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {confInfo.whatsappUrl && (
                                <a
                                  href={confInfo.whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={`WhatsApp: ${customerName} (${confInfo.formattedPhone})`}
                                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl border hover:opacity-85 active:scale-90 transition-transform flex items-center justify-center shrink-0 cursor-pointer"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${theme.accent} 12%, transparent)`,
                                    borderColor: `color-mix(in srgb, ${theme.accent} 25%, transparent)`,
                                    color: theme.accent,
                                  }}
                                >
                                  <WhatsAppSvgIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                </a>
                              )}
                              <span
                                className="text-xs sm:text-sm font-bold tabular-nums text-right"
                                style={{ color: theme.textPrimary }}
                              >
                                {formatCurrency(item.amount_total || 0)}
                              </span>
                            </div>
                          </div>

                          {/* Faixa 2 (100% largura): Nome completo + Serviço + Status em linha única */}
                          <div className="min-w-0">
                            <p
                              className="font-bold text-sm sm:text-[15px] leading-snug break-words tracking-tight"
                              style={{ color: theme.textPrimary }}
                            >
                              {customerName}
                            </p>

                            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-0.5">
                              <span className="text-xs leading-snug" style={{ color: theme.textSecondary }}>
                                <span className="opacity-85 font-medium">{serviceName}</span>
                                {proName && <span className="opacity-65"> · com {proName.split(' ')[0]}</span>}
                              </span>

                              {isInProgress ? (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                                  style={{
                                    backgroundColor: 'rgba(139, 92, 246, 0.14)',
                                    color: '#8B5CF6',
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse"
                                    style={{ backgroundColor: '#8B5CF6' }}
                                  />
                                  Em atendimento
                                </span>
                              ) : isArrived ? (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                                  style={{
                                    backgroundColor: 'rgba(59, 130, 246, 0.14)',
                                    color: '#3B82F6',
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: '#3B82F6' }}
                                  />
                                  Cliente chegou
                                </span>
                              ) : isOverdueSchedule ? (
                                <span
                                  className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                                  style={{
                                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                    color: '#EF4444',
                                  }}
                                >
                                  {isOverdueDay ? 'Dia atrasado' : 'Horário atrasado'}
                                </span>
                              ) : null}

                              {isPending && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${theme.accent} 14%, transparent)`,
                                    color: theme.accent,
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: theme.accent }}
                                  />
                                  Aguardando confirmação
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>

        {/* Right col */}
        <div className="flex flex-col gap-4">
          {/* Semana card */}
          <div className="glass-card p-5 flex flex-col">
            <div className="flex items-center gap-2 mb-3">
              <ArrowUpRight className="w-4 h-4" style={{ color: theme.accent }} />
              <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>Previsão da Semana</span>
            </div>
            <p className="font-serif text-3xl font-bold mb-0.5" style={{ color: theme.textPrimary }}>
              {formatCurrency(futureRevenue)}
            </p>
            <p className="text-xs mb-5" style={{ color: theme.textMuted }}>faturamento previsto</p>

            {/* Mini bar chart */}
            <div className="flex items-end gap-1.5 h-16 mt-auto">
              {futureWeekHeights.every(h => h === 0) ? (
                <div className="w-full flex items-center justify-center text-xs opacity-70" style={{ color: theme.textSecondary }}>
                  Nenhuma previsão disponível
                </div>
              ) : (
                futureWeekHeights.map((h, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
                    <div
                      className="chart-bar w-full"
                      style={{ height: `${Math.max(4, h)}%`, opacity: i === futureWeekHeights.indexOf(Math.max(...futureWeekHeights)) ? 1 : 0.45, background: theme.accent, borderRadius: '2px' }}
                    />
                    <span className="text-[9px]" style={{ color: theme.textMuted }}>{weekDays[i]}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Top Serviços */}
          <div className="glass-card p-5">
            <h4 className="font-bold text-sm mb-4" style={{ color: theme.textPrimary }}>Top serviços</h4>

            {topServices.length === 0 ? (
              <div className="text-center py-4 text-xs opacity-70" style={{ color: theme.textSecondary }}>
                Sem informações suficientes
              </div>
            ) : (
              <div className="space-y-3">
                {topServices.map((s, i) => (
                  <div key={i} className="flex flex-col">
                    <div className="flex justify-between items-center text-xs mb-1">
                      <span className="font-semibold truncate mr-2" style={{ color: theme.textPrimary }}>{s.name}</span>
                      <span style={{ color: theme.textSecondary, flexShrink: 0 }}>{s.count} agend.</span>
                    </div>
                    <div className="text-xs font-medium text-right mb-2" style={{ color: theme.accent }}>
                      {formatCurrency(s.revenue)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal de Agendamento */}
      {bookingModalOpen && (
        <BookingModal
          tenantId={tenantId}
          services={services.filter(s => s.active)}
          professionals={professionals.filter(p => p.active !== false && (!p.status || p.status === 'active'))}
          businessHours={businessHours}
          onClose={() => setBookingModalOpen(false)}
          onCreate={async (input) => {
            await createBooking.mutateAsync(input);
            setBookingModalOpen(false);
          }}
          isLoading={createBooking.isPending}
        />
      )}

      {selectedBooking && (
        <BookingDetailSheet
          booking={selectedBooking}
          onClose={() => setSelectedBooking(null)}
          onConfirmBooking={(_id, b) => {
            if (!engine.hasPermission('agenda.editar')) {
              setShowUpgradeModal('agenda.editar');
              return;
            }
            setBookingToConfirm(b || selectedBooking);
          }}
          onStatusChange={async (id, status) => {
            if (!engine.hasPermission('agenda.editar')) {
              setShowUpgradeModal('agenda.editar');
              return;
            }
            await updateStatus.mutateAsync({ id, status });
            if (status === 'canceled' || status === 'no_show') {
              setSelectedBooking(null);
            } else {
              setSelectedBooking((prev: any) => prev ? {
                ...prev,
                status,
                ...(status === 'confirmed' || status === 'arrived' || status === 'in_progress' || status === 'completed'
                  ? { confirmation_status: 'confirmed' }
                  : {}),
                ...(status === 'completed' ? { amount_paid: prev.amount_total, payment_status: 'paid' } : {})
              } : null);
            }
          }}
          onDelete={async (id) => {
            if (!engine.hasPermission('agenda.editar')) {
              setShowUpgradeModal('agenda.editar');
              return;
            }
            await deleteBooking.mutateAsync(id);
            setSelectedBooking(null);
          }}
          onEdit={(b) => {
            if (!engine.hasPermission('agenda.editar')) {
              setShowUpgradeModal('agenda.editar');
              return;
            }
            setEditingBooking(b);
          }}
          isUpdating={updateStatus.isPending || deleteBooking.isPending || confirmBooking.isPending}
        />
      )}

      {bookingToConfirm && (
        <BookingConfirmationModal
          booking={bookingToConfirm}
          initialStep="confirm"
          onClose={() => setBookingToConfirm(null)}
          onConfirm={executeConfirmBooking}
        />
      )}

      {editingBooking && (
        <EditBookingModal
          tenantId={tenantId}
          booking={editingBooking}
          services={services}
          professionals={professionals}
          businessHours={businessHours}
          onClose={() => setEditingBooking(null)}
          onSave={async (fields) => {
            await updateBooking.mutateAsync(fields);
            setEditingBooking(null);
            setSelectedBooking(null);
          }}
          isLoading={updateBooking.isPending}
        />
      )}

      {showUpgradeModal && (
        <UpgradeModal
          onClose={() => setShowUpgradeModal(null)}
          feature={showUpgradeModal}
        />
      )}
    </div>
  );
}
