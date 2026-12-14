import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTenantSlug } from '../../hooks/useTenantSlug';
import { supabase } from '../../integrations/supabase/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCancelBooking, useRescheduleBooking, useBookingsRealtime } from '../../hooks/useBookings';
import { format, isBefore, addHours, startOfDay, endOfDay, differenceInCalendarDays } from 'date-fns';
import { generateAvailableSlots, resolveEffectiveBusinessHoursForDate } from '../../lib/availability';
import type { Slot } from '../../lib/availability';
import { formatBookingServicesLabel, getBookingServiceItems, getBookingTotalDuration } from '../../lib/bookingServices';
import {
  buildHorizonDateList,
  CAROUSEL_LOAD_MORE_STEP,
  INITIAL_CAROUSEL_DAYS_CAP,
  isDateWithinBookingHorizon,
  isSameCalendarDate,
  resolveMaxAdvanceDays,
} from '../../lib/bookingHorizon';
import { ptBR } from 'date-fns/locale';
import { Calendar, Clock, ArrowLeft, Loader2, ShieldCheck, X, AlertTriangle, Plus } from 'lucide-react';
import { usePhoneFormat } from '../../hooks/usePhoneFormat';
import { getThemeById, adjustColorBrightness, normalizeAccentColor } from '../../contexts/ThemeContext';
import { usePublicStore } from '../../hooks/usePublicStore';
import { motion, AnimatePresence } from 'framer-motion';
import { getThemeContrastEngine } from '../../lib/themeEngine';
import toast from 'react-hot-toast';
import { getTenantPublicUrl } from '../../lib/tenantUrl';
import { useTenantPortalTheme } from '../../hooks/useTenantPortalTheme';
import { PortalLoadingScreen } from '../../components/public/PortalLoadingScreen';
import { useLockBodyScroll } from '../../hooks/useLockBodyScroll';
import { useIOSStatusBarColor } from '../../components/ui/IOSStatusBarShield';

const formatDuration = (minutes: number | null | undefined): string => {
  if (!minutes || minutes <= 0) return '';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}min`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins} min`;
};

export default function ClientPortal() {
  const slugFromHook = useTenantSlug();
  const { slug: paramSlug } = useParams<{ slug?: string }>();
  const slug = slugFromHook ?? paramSlug ?? undefined;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const phoneFormat = usePhoneFormat("pt");

  const [phone, setPhone] = useState('');
  const [isLogged, setIsLogged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);

  const { data: storeData, isLoading: loadingStore } = usePublicStore(slug || '');
  const tenant = storeData?.tenant;
  const settings = storeData?.settings;
  const storeName = settings?.fantasy_name || tenant?.name || '';
  const portalTheme = useTenantPortalTheme(slug, storeData?.settings, tenant);

  useEffect(() => {
    if (storeName) {
      document.title = `${storeName} | Agendamento Online`;

      const updateMeta = (selector: string, attr: string, value: string) => {
        let el = document.querySelector(selector);
        if (!el) {
          el = document.createElement("meta");
          if (selector.includes("property=")) {
            const prop = selector.match(/property="([^"]+)"/)?.[1];
            if (prop) el.setAttribute("property", prop);
          } else if (selector.includes("name=")) {
            const name = selector.match(/name="([^"]+)"/)?.[1];
            if (name) el.setAttribute("name", name);
          }
          document.head.appendChild(el);
        }
        el.setAttribute(attr, value);
      };

      const pageImg = settings?.logo_url || settings?.banner_url;
      if (pageImg) {
        updateMeta('meta[property="og:image"]', "content", pageImg);
        updateMeta('meta[property="twitter:image"]', "content", pageImg);
      }
      if (settings?.short_description) {
        updateMeta('meta[property="og:description"]', "content", settings.short_description);
        updateMeta('meta[name="description"]', "content", settings.short_description);
        updateMeta('meta[property="twitter:description"]', "content", settings.short_description);
      }
      updateMeta('meta[property="og:title"]', "content", `${storeName} | Agendamento Online`);
      updateMeta('meta[property="twitter:title"]', "content", `${storeName} | Agendamento Online`);
      updateMeta('meta[property="og:site_name"]', "content", storeName);

      if (settings?.logo_url) {
        let linkIcon = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
        if (!linkIcon) {
          linkIcon = document.createElement('link');
          linkIcon.rel = 'icon';
          document.head.appendChild(linkIcon);
        }
        linkIcon.href = settings.logo_url;
      }
    }
  }, [storeName, settings]);
  
  // Habilitar atualizações em tempo real para o portal do cliente
  useBookingsRealtime(tenant?.id || null);

  // Cancel State
  const [bookingToCancel, setBookingToCancel] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Reschedule State
  const [rescheduleBooking, setRescheduleBooking] = useState<any>(null);
  const [newDate, setNewDate] = useState<Date | null>(null);
  const [newTime, setNewTime] = useState<string>('');

  useLockBodyScroll(Boolean(bookingToCancel || rescheduleBooking));

  // Auto-login em modo demonstração
  useEffect(() => {
    if (tenant?.isDemo && tenant?.slug) {
      const storedPhone = localStorage.getItem(`demo_${tenant.slug}_phone`);
      if (storedPhone) {
        setPhone(phoneFormat.format(storedPhone));
        setCustomerId('demo_customer_' + storedPhone);
        setIsLogged(true);
      }
    }
  }, [tenant?.isDemo, tenant?.slug]);

  // Auto-login por order ou telefone nos parâmetros da URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orderParam = params.get('order');
    const phoneParam = params.get('phone');

    if (orderParam && tenant?.id && !isLogged) {
      supabase
        .rpc('get_public_booking_confirmation', {
          p_tenant_id: tenant.id,
          p_order_number: orderParam,
        })
        .then(({ data }) => {
          const bk = data as any;
          if (bk?.customer_id) {
            setCustomerId(bk.customer_id);
            setIsLogged(true);
            const customerPhone = bk?.customers?.phone;
            if (customerPhone) {
              setPhone(phoneFormat.format(customerPhone));
            }
          }
        });
    } else if (phoneParam && tenant?.id && !isLogged) {
      const cleanPhone = phoneParam.replace(/\D/g, '');
      supabase
        .rpc('get_customer_by_phone', { p_tenant_id: tenant.id, p_phone: cleanPhone })
        .then(({ data }) => {
          if (typeof data === 'string' && data) {
            setCustomerId(data);
            setIsLogged(true);
            setPhone(phoneFormat.format(cleanPhone));
          } else {
            const customer = Array.isArray(data) ? data[0] : data;
            if (customer?.id) {
              setCustomerId(customer.id);
              setIsLogged(true);
              setPhone(phoneFormat.format(customer.phone || cleanPhone));
            }
          }
        });
    }
  }, [tenant?.id, isLogged]);


  // Tenant Info

  // Bookings Fetch
  const { data: bookings = [], isLoading: loadingBookings } = useQuery<any[]>({
    queryKey: ['customer-bookings', customerId],
    queryFn: async () => {
      if (tenant?.isDemo) {
        const stored = JSON.parse(localStorage.getItem(`demo_${tenant.slug}_bookings`) || '[]');
        return stored.map((b: any) => ({
          id: b.id,
          order_number: b.order_number,
          scheduled_at: b.date ? `${b.date}T${b.time}:00` : new Date().toISOString(),
          status: b.status || 'confirmed',
          reschedule_count: 0,
          notes: b.notes,
          service_id: b.service_id,
          professional_id: b.professional_id,
          amount_total: b.service_price || 0,
          service: {
            name: b.service_name,
            price: b.service_price,
            duration_minutes: b.service_duration,
          },
          services: {
            name: b.service_name,
            price: b.service_price,
            duration_minutes: b.service_duration,
          },
          professional: {
            name: b.professional_name,
            photo_url: b.professional_photo_url || null,
          },
          professionals: {
            name: b.professional_name,
            photo_url: b.professional_photo_url || null,
          },
        }));
      }
      const { data, error } = await supabase
        .rpc('get_customer_bookings_secure', { p_customer_id: customerId });
      if (error) throw error;
      return data as any[];
    },
    enabled: !!customerId,
  });

  const cancelMutation = useCancelBooking(tenant?.id);
  const rescheduleMutation = useRescheduleBooking(tenant?.id);
  const [visibleDaysLimit, setVisibleDaysLimit] = useState(INITIAL_CAROUSEL_DAYS_CAP);

  const maxAdvanceDays = useMemo(
    () => resolveMaxAdvanceDays((settings as any)?.max_advance_days, !!settings),
    [settings]
  );

  const originalRescheduleDay = useMemo(
    () => (rescheduleBooking?.scheduled_at ? startOfDay(new Date(rescheduleBooking.scheduled_at)) : null),
    [rescheduleBooking?.scheduled_at]
  );

  const horizonData = useMemo(
    () =>
      buildHorizonDateList({
        maxAdvanceDays,
        visibleCount: visibleDaysLimit,
        selectedDate: newDate,
        preserveExtraDate: originalRescheduleDay,
      }),
    [maxAdvanceDays, visibleDaysLimit, newDate, originalRescheduleDay]
  );

  const availableDays = useMemo(() => {
    return horizonData.dates.map((d) => {
      const h = resolveEffectiveBusinessHoursForDate(
        d,
        storeData?.businessHours || [],
        storeData?.specialBusinessHours || []
      );
      const isOriginalDay = originalRescheduleDay ? isSameCalendarDate(d, originalRescheduleDay) : false;
      const isAllowedByHorizon = isOriginalDay || isDateWithinBookingHorizon(d, maxAdvanceDays);
      return { date: d, isOpen: h?.is_open === true && isAllowedByHorizon };
    });
  }, [horizonData.dates, storeData?.businessHours, storeData?.specialBusinessHours, originalRescheduleDay, maxAdvanceDays]);

  const isFarFutureSelection = useMemo(() => {
    if (!newDate || tenant?.isDemo) return false;
    return differenceInCalendarDays(startOfDay(newDate), startOfDay(new Date())) >= 360;
  }, [newDate, tenant?.isDemo]);

  const { data: farFutureDayData } = useQuery({
    queryKey: [
      'portalFarDay',
      tenant?.id ?? '',
      newDate ? format(newDate, 'yyyy-MM-dd') : '',
    ],
    enabled: !!tenant?.id && !!rescheduleBooking && isFarFutureSelection && !!newDate,
    staleTime: 0,
    queryFn: async () => {
      const dayStartIso = startOfDay(newDate!).toISOString();
      const dayEndIso = endOfDay(newDate!).toISOString();
      const [{ data: extraBlocks }, { data: extraSlots }] = await Promise.all([
        supabase
          .from('professional_blocked_times')
          .select('*')
          .eq('tenant_id', tenant!.id)
          .gte('ends_at', dayStartIso)
          .lte('starts_at', dayEndIso),
        supabase.rpc('get_public_booking_slots', {
          p_tenant_id: tenant!.id,
          p_start: dayStartIso,
          p_end: dayEndIso,
        }),
      ]);
      return {
        blockedTimes: extraBlocks ?? [],
        bookings: extraSlots ?? [],
      };
    },
  });

  const availableSlots: Slot[] = useMemo(() => {
    if (!newDate || !rescheduleBooking) return [];
    const isOriginalDay = originalRescheduleDay ? isSameCalendarDate(newDate, originalRescheduleDay) : false;
    if (!isOriginalDay && !isDateWithinBookingHorizon(newDate, maxAdvanceDays)) return [];

    const primaryService =
      storeData?.services?.find((s: any) => s.id === rescheduleBooking.service_id) ||
      rescheduleBooking.services;
    const itemList = getBookingServiceItems(rescheduleBooking);
    const servicesForReschedule =
      itemList.length > 0
        ? itemList.map((it) => {
            const catalog = storeData?.services?.find((s: any) => s.id === it.service_id);
            return {
              id: it.service_id,
              name: it.service_name,
              duration_minutes: it.duration_minutes || catalog?.duration_minutes || 30,
              buffer_minutes: it.buffer_minutes ?? catalog?.buffer_minutes ?? 0,
            };
          })
        : primaryService
          ? [
              {
                ...primaryService,
                duration_minutes:
                  rescheduleBooking.duration_minutes ?? primaryService.duration_minutes ?? 30,
                buffer_minutes:
                  rescheduleBooking.buffer_minutes ?? primaryService.buffer_minutes ?? 0,
              },
            ]
          : [];
    if (servicesForReschedule.length === 0) return [];

    const mergedBlocked = farFutureDayData?.blockedTimes?.length
      ? [...(storeData?.professionalBlockedTimes || []), ...farFutureDayData.blockedTimes]
      : storeData?.professionalBlockedTimes || [];

    const rawBookings = farFutureDayData?.bookings?.length
      ? [...(storeData?.bookings || []), ...farFutureDayData.bookings]
      : storeData?.bookings || [];

    const otherBookings = rawBookings.filter((bk: any) => bk.id !== rescheduleBooking.id);

    return generateAvailableSlots(
      newDate,
      servicesForReschedule[0],
      rescheduleBooking.professional_id || 'any',
      storeData?.professionals || [],
      storeData?.services || [],
      storeData?.businessHours || [],
      storeData?.professionalWorkingHours || [],
      mergedBlocked,
      otherBookings,
      storeData?.professionalServices || [],
      servicesForReschedule,
      (rescheduleBooking.service_location as 'instore' | 'home') || 'instore',
      null,
      undefined,
      storeData?.specialBusinessHours || []
    );
  }, [newDate, rescheduleBooking, storeData, maxAdvanceDays, farFutureDayData, originalRescheduleDay]);

  const visibleSlots = useMemo(() => {
    return availableSlots.filter(
      (s) => s.available || (s.unavailableReason !== 'past' && s.unavailableReason !== 'no_fit')
    );
  }, [availableSlots]);

  useEffect(() => {
    if (!newDate || !rescheduleBooking || rescheduleMutation.isPending) return;
    const selectedKey = format(newDate, 'yyyy-MM-dd');
    const dayEntry = availableDays.find((d) => format(d.date, 'yyyy-MM-dd') === selectedKey);
    if (dayEntry && !dayEntry.isOpen) {
      setNewDate(null);
      setNewTime('');
      return;
    }
    if (newTime && availableSlots.length > 0) {
      const slotEntry = availableSlots.find((s) => s.time === newTime);
      if (!slotEntry || !slotEntry.available) {
        setNewTime('');
      }
    }
  }, [newDate, newTime, rescheduleBooking, availableDays, availableSlots, rescheduleMutation.isPending]);
  const theme = useMemo(() => {
    const presetId = settings?.theme_preset || "classic";
    const base = getThemeById(presetId);
    if (!settings?.custom_palette) return base;

    const palette = { ...settings.custom_palette, primary: normalizeAccentColor(settings.custom_palette.primary) };
    let btnTextColor = base.btnPrimaryText;
    if (palette.primary) {
      const hex = palette.primary.replace("#", "");
      const r = parseInt(hex.substring(0, 2), 16) || 201;
      const g = parseInt(hex.substring(2, 4), 16) || 150;
      const b = parseInt(hex.substring(4, 6), 16) || 59;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      btnTextColor = lum > 145 ? "#0F172A" : "#FFFFFF";
    }

    const bgHex = (palette.background || base.bg).replace("#", "");
    const bgR = parseInt(bgHex.substring(0, 2), 16) || 14;
    const bgG = parseInt(bgHex.substring(2, 4), 16) || 16;
    const bgB = parseInt(bgHex.substring(4, 6), 16) || 19;
    const bgLum = 0.2126 * bgR + 0.7152 * bgG + 0.0722 * bgB;
    const isDarkBg = bgLum < 135;

    const dynamicBorder = isDarkBg ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0";
    const dynamicTextSecondary = isDarkBg ? "#A1A1AA" : "#475569";
    const dynamicTextMuted = isDarkBg ? "#71717A" : "#64748B";

    const fontSerif =
      palette.fontStyle === "sans"
        ? "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif"
        : "'Playfair Display', Georgia, serif";

    return {
      ...base,
      fontSerif,
      ...(palette.background && { bg: palette.background }),
      ...(palette.text && { textPrimary: palette.text }),
      textSecondary: dynamicTextSecondary,
      textMuted: dynamicTextMuted,
      border: dynamicBorder,
      cardBorder: dynamicBorder,
      inputBorder: dynamicBorder,
      ...(palette.card && {
        cardBg: palette.card,
        bgCard: palette.card,
        bgSidebar: palette.card,
        sidebarBg: palette.card,
        inputBg: isDarkBg ? "#121417" : "#FFFFFF",
        bgInput: isDarkBg ? "#121417" : "#FFFFFF",
      }),
      ...(palette.primary && {
        accent: palette.primary,
        accentLight: adjustColorBrightness(palette.primary, 15),
        accentHover: adjustColorBrightness(palette.primary, 8),
        accentMuted: `${palette.primary}25`,
        accentGradient: `linear-gradient(135deg, ${palette.primary}, ${palette.primary})`,
        btnPrimaryBg: `linear-gradient(135deg, ${palette.primary}, ${palette.primary})`,
        btnPrimaryText: btnTextColor,
        btnPrimaryHover: 'none',
        borderActive: palette.primary,
        inputFocusBorder: palette.primary,
        shadowAccent: 'none',
      }),
    };
  }, [settings?.theme_preset, settings?.custom_palette]);
  
  const contrast = useMemo(() => getThemeContrastEngine(theme), [theme]);
  useIOSStatusBarColor(theme.bg || (contrast.isDark ? '#0B0B0D' : '#FFFFFF'));

  useEffect(() => {
    const prev = document.documentElement.getAttribute('data-theme-mode');
    document.documentElement.setAttribute('data-theme-mode', contrast.isDark ? 'dark' : 'light');
    return () => {
      if (prev) document.documentElement.setAttribute('data-theme-mode', prev);
    };
  }, [contrast.isDark]);

  // ── Favicon ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (settings?.logo_url) {
      const link: HTMLLinkElement = document.querySelector("link[rel*='icon']") || document.createElement('link');
      link.type = 'image/x-icon';
      link.rel = 'icon';
      link.href = settings.logo_url;
      document.head.appendChild(link);
    }
  }, [settings?.logo_url]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone || !tenant) return;
    setLoading(true);

    try {
      // FIX #5: bookings save phone as raw digits only (cleanPhone = customerPhone.replace(/\D/g, ''))
      // So we must search with digits-only too — NOT with the formatted mask version
      const cleanPhone = phone.replace(/\D/g, '');

      if (tenant?.isDemo) {
        setCustomerId('demo_customer_' + cleanPhone);
        setIsLogged(true);
        toast.success('Agendamentos carregados!');
        return;
      }

      const { data: customerIdData, error } = await supabase
        .rpc('get_customer_by_phone', { p_tenant_id: tenant.id, p_phone: cleanPhone });

      if (error) {
        toast.error('Falha de conexão ao buscar seus agendamentos. Verifique sua internet e tente novamente.');
        return;
      }

      const resolvedId =
        typeof customerIdData === 'string'
          ? customerIdData
          : (Array.isArray(customerIdData) ? customerIdData[0]?.id : (customerIdData as any)?.id);

      if (resolvedId) {
        setCustomerId(resolvedId);
        setIsLogged(true);
      } else {
        toast.error('Nenhum agendamento encontrado para este telefone.');
      }
    } catch (err) {
      console.error(err);
      toast.error('Falha de conexão. Tente novamente em alguns segundos.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelClick = (booking: any) => {
    const settings = storeData?.settings;
    if (!settings) return;

    if (!settings.allow_cancel) {
      toast.error('O salão não permite cancelamentos pelo portal.');
      return;
    }

    setCancelReason("Imprevisto");
    setBookingToCancel(booking);
  };

  const handleCancelConfirm = async () => {
    if (!bookingToCancel) return;
    setLoading(true);
    if (tenant?.isDemo) {
      const stored = JSON.parse(localStorage.getItem(`demo_${tenant.slug}_bookings`) || '[]');
      const updated = stored.map((b: any) =>
        b.id === bookingToCancel.id ? { ...b, status: 'canceled', cancel_reason: cancelReason } : b
      );
      localStorage.setItem(`demo_${tenant.slug}_bookings`, JSON.stringify(updated));
      toast.success('Agendamento cancelado com sucesso!');
      qc.invalidateQueries({ queryKey: ['customer-bookings', customerId] });
      setBookingToCancel(null);
      setLoading(false);
      return;
    }

    try {
      await cancelMutation.mutateAsync({
        bookingId: bookingToCancel.id,
        reason: cancelReason,
        actorType: 'client',
        customerId: customerId || bookingToCancel.customer_id || null,
        accessCode: bookingToCancel.access_code || null,
        customerPhone: phone || null,
      });
      toast.success('Agendamento cancelado com sucesso!');
      qc.invalidateQueries({ queryKey: ['customer-bookings', customerId] });
      setBookingToCancel(null);
    } catch (err: any) {
      toast.error(`Erro ao cancelar: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Checks if a booking is still within the reschedule deadline window.
   * The deadline is measured from NOW vs the existing scheduled_at (old time).
   * i.e. if deadline = 24h, client must request reschedule at least 24h before the old appointment.
   */
  const isWithinRescheduleDeadline = (booking: any): boolean => {
    const s = storeData?.settings;
    if (!s?.allow_reschedule) return false;
    const deadlineHours = s.reschedule_deadline_hours ?? null;
    if (deadlineHours === null) return true;
    const oldAppointment = new Date(booking.scheduled_at);
    const cutoff = new Date(oldAppointment.getTime() - deadlineHours * 60 * 60 * 1000);
    return new Date() <= cutoff;
  };

  /**
   * Checks if booking has not exceeded max_reschedules (from settings).
   */
  const hasReschedulesLeft = (booking: any): boolean => {
    const s = storeData?.settings;
    const max = (s as any)?.max_reschedules ?? 999; // 999 = unlimited when not set
    const current = booking.reschedule_count ?? 0;
    return current < max;
  };

  const handleRescheduleSubmit = async () => {
    if (!rescheduleBooking || !newDate || !newTime) return;

    const s = storeData?.settings;
    if (!s) return;

    // ── Policy Guard 1: allow_reschedule flag ──
    if (!s.allow_reschedule) {
      toast.error('O salão não permite reagendamentos pelo portal.');
      return;
    }

    // ── Policy Guard 2: deadline (must be BEFORE the old appointment minus deadline hours) ──
    if (!isWithinRescheduleDeadline(rescheduleBooking)) {
      const hours = s.reschedule_deadline_hours ?? 24;
      toast.error(`Prazo esgotado. O reagendamento deve ser feito com pelo menos ${hours}h de antecedência do horário atual do seu agendamento.`);
      return;
    }

    // ── Policy Guard 3: max_reschedules limit ──
    if (!hasReschedulesLeft(rescheduleBooking)) {
      const max = (s as any)?.max_reschedules ?? 1;
      toast.error(`Limite atingido. Este agendamento já foi reagendado ${max}x (máximo permitido pelo salão).`);
      return;
    }

    if (tenant?.isDemo) {
      const stored = JSON.parse(localStorage.getItem(`demo_${tenant.slug}_bookings`) || '[]');
      const updated = stored.map((b: any) =>
        b.id === rescheduleBooking.id ? { ...b, date: format(newDate, 'yyyy-MM-dd'), time: newTime } : b
      );
      localStorage.setItem(`demo_${tenant.slug}_bookings`, JSON.stringify(updated));
      toast.success('Agendamento reagendado com sucesso!');
      qc.invalidateQueries({ queryKey: ['customer-bookings', customerId] });
      setRescheduleBooking(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      // Build ISO timestamp preserving local timezone offset
      const tzOffsetMin = -new Date().getTimezoneOffset();
      const pad = (n: number) => String(n).padStart(2, '0');
      const tzSign = tzOffsetMin >= 0 ? '+' : '-';
      const tzAbs = Math.abs(tzOffsetMin);
      const tzStr = `${tzSign}${pad(Math.floor(tzAbs / 60))}:${pad(tzAbs % 60)}`;
      const scheduledAt = `${format(newDate, 'yyyy-MM-dd')}T${newTime}:00${tzStr}`;

      const chosenSlotObj = availableSlots.find((s) => s.time === newTime);
      const resolvedProId =
        rescheduleBooking.professional_id ||
        chosenSlotObj?.availableProIds?.[0] ||
        null;

      await rescheduleMutation.mutateAsync({
        bookingId: rescheduleBooking.id,
        newTime: scheduledAt,
        newProId: resolvedProId,
        actorType: 'client',
        customerId: customerId || rescheduleBooking.customer_id || null,
        accessCode: rescheduleBooking.access_code || null,
        customerPhone: phone || null,
      });
      toast.success('Agendamento reagendado com sucesso!');
      setRescheduleBooking(null);
      qc.invalidateQueries({ queryKey: ['customer-bookings', customerId] });
    } catch (err: any) {
      toast.error(`Erro ao reagendar: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  if (loadingStore) {
    return (
      <PortalLoadingScreen
        portalTheme={portalTheme}
        message="Buscando histórico e reservas ativas…"
        badgeText="Portal do Cliente"
      />
    );
  }

  const isTenantInactive = !tenant || Boolean(tenant.deleted_at) || ['blocked', 'suspended', 'deleted', 'canceled'].includes(tenant.status) || (tenant.status !== 'active' && tenant.status !== 'trial');

  if (isTenantInactive) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center font-sans transition-colors duration-300"
        style={{
          backgroundColor: portalTheme.bg || "#000000",
          color: portalTheme.textPrimary || "#FFFFFF",
        }}
      >
        <AlertTriangle
          className="w-8 h-8 mb-6 opacity-85"
          style={{ color: portalTheme.accent }}
        />
        <p
          className="text-sm leading-relaxed mb-8 max-w-xs mx-auto"
          style={{ color: portalTheme.textMuted || "#A1A1A6" }}
        >
          O portal do cliente para este estabelecimento não está acessível no momento pois a conta foi desativada ou está temporariamente suspensa.
        </p>
        <button
          type="button"
          onClick={() => window.history.back()}
          className="px-8 py-3 rounded-full font-medium text-sm border hover:opacity-80 transition-opacity"
          style={{
            borderColor: portalTheme.cardBorder,
            color: portalTheme.textPrimary,
          }}
        >
          Voltar
        </button>
        <div
          className="flex items-center gap-2 mt-12 text-[10px] font-mono"
          style={{ color: portalTheme.textMuted || "#71717A" }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: portalTheme.accent }}
          />
          Portal do Cliente
        </div>
      </div>
    );
  }



  const isDark = contrast.isDark;
  const sidebarBackground = isDark ? theme.sidebarBg : "#FFFFFF";
  const cardBorderColor = isDark ? theme.cardBorder : "#E5E7EB";

  const storeHeader = (
    <div
      className="relative mb-6"
      style={{ paddingTop: "var(--app-safe-top, env(safe-area-inset-top, 0px))" }}
    >
      {/* Cover Banner */}
      <div className="relative w-full h-44 sm:h-52 shrink-0 overflow-hidden bg-neutral-900">
        {settings?.banner_url ? (
          <>
            <img
              src={settings.banner_url}
              alt="Capa"
              className="w-full h-full object-cover scale-105"
              style={{ filter: isDark ? "brightness(0.9)" : "brightness(0.98)" }}
            />
            {isDark && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(to top, ${sidebarBackground} 0%, rgba(0,0,0,0.7) 30%, transparent 70%)`,
                }}
              />
            )}
          </>
        ) : (
          <div
            className="w-full h-full relative"
            style={{
              background: `linear-gradient(135deg, ${theme.accent}25 0%, ${sidebarBackground} 100%)`,
            }}
          />
        )}

        {/* Back Button */}
        <button
          onClick={() => navigate(`/${slug}`)}
          className="absolute top-4 left-4 z-20 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/50 backdrop-blur-xl text-white text-[11px] font-bold shadow-xl border border-white/20 transition-all active:scale-95 hover:bg-black/70 font-sans"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar ao Salão</span>
        </button>
      </div>

      {/* Profile & Info Content */}
      <div className="px-6 sm:px-8 relative z-10 flex flex-col items-center text-center -mt-16 sm:-mt-20 pb-8">
        {/* Avatar */}
        <button 
          onClick={() => navigate(`/${slug}`)}
          className="relative mb-3.5 block cursor-pointer hover:scale-105 active:scale-95 transition-all duration-300"
          title="Voltar ao Salão"
        >
          <div
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl overflow-hidden relative"
            style={{
              border: `4px solid ${sidebarBackground}`,
              background: isDark ? "#1A1A1A" : "#F1F5F9",
              boxShadow: isDark
                ? `0 12px 36px -4px rgba(0,0,0,0.7), 0 0 0 1px ${cardBorderColor}`
                : `0 12px 30px -4px rgba(0,0,0,0.1), 0 0 0 1px ${cardBorderColor}`,
            }}
          >
            {settings?.logo_url ? (
              <img src={settings.logo_url} alt={storeName} className="w-full h-full object-cover" />
            ) : (
              <div
                className="w-full h-full flex items-center justify-center font-black text-3xl sm:text-4xl"
                style={{
                  background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent}dd)`,
                  color: theme.btnPrimaryText,
                }}
              >
                {storeName.charAt(0)}
              </div>
            )}
          </div>
        </button>

        <span className="inline-block px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest border mb-1" style={{ borderColor: `${theme.accent}40`, backgroundColor: `${theme.accent}15`, color: theme.accent }}>
          Portal do Cliente
        </span>
        
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: contrast.titleColor, fontFamily: theme.fontSerif }}>
          {storeName}
        </h1>
        
        <p className="text-[13px] sm:text-[14px] mt-0.5 font-medium max-w-[320px] leading-relaxed" style={{ color: contrast.descriptionColor }}>
          {settings?.slogan || settings?.short_description || settings?.address || "Gerencie seus agendamentos e histórico completo."}
        </p>

        {isLogged && (
          <button
            onClick={() => { setIsLogged(false); setCustomerId(null); setPhone(''); }}
            className="text-xs font-bold underline opacity-80 hover:opacity-100 transition-opacity mt-2"
            style={{ color: theme.textSecondary }}
          >
            Sair desta conta
          </button>
        )}
      </div>
    </div>
  );

  if (!isLogged) {
    return (
      <div className="min-h-screen pb-16 transition-colors" style={{ backgroundColor: theme.bg, color: theme.textPrimary, fontFamily: theme.fontSerif }}>
        {storeHeader}

        <div className="max-w-md mx-auto px-4">
          <div className="rounded-3xl p-8 shadow-2xl border backdrop-blur-xl" style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}>
            <div className="text-center mb-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border mx-auto mb-3" style={{ backgroundColor: `${theme.accent}15`, borderColor: `${theme.accent}30`, color: theme.accent }}>
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-2xl font-serif font-bold mb-1" style={{ color: theme.textPrimary }}>Acessar Meus Agendamentos</h2>
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                Digite seu número de WhatsApp para consultar, reagendar ou cancelar seus horários no salão <strong>{tenant.name}</strong>.
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase mb-2" style={{ color: theme.textPrimary }}>Número do WhatsApp</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(phoneFormat.format(e.target.value))}
                  placeholder="(11) 99999-9999"
                  className="w-full p-3.5 rounded-2xl border focus:ring-2 focus:outline-none transition-all font-mono text-sm"
                  style={{ 
                    backgroundColor: theme.inputBg,
                    borderColor: theme.inputBorder,
                    color: theme.textPrimary,
                    outlineColor: theme.accent
                  }}
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-4 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-98 shadow-lg"
                style={{ background: theme.accentGradient, color: theme.btnPrimaryText, boxShadow: theme.shadowAccent }}
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Entrar no Portal →'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const visibleClientBookings = (bookings as any[]).filter((b: any) => {
    if (b.status === 'pending' && b.payment_mode !== 'local' && b.created_at) {
      const ageMs = Date.now() - new Date(b.created_at).getTime();
      if (ageMs > 15 * 60 * 1000) return false;
    }
    return true;
  });
  const futureBookings = visibleClientBookings.filter((b: any) => new Date(b.scheduled_at) >= new Date() && !['canceled', 'no_show', 'completed'].includes(b.status));
  const pastBookings = visibleClientBookings.filter((b: any) => new Date(b.scheduled_at) < new Date() || ['canceled', 'no_show', 'completed'].includes(b.status));

  return (
    <div className="min-h-screen pb-20 transition-colors bg-[#050505]" style={{ backgroundColor: theme.bg, color: theme.textPrimary, fontFamily: theme.fontSerif }}>
      {storeHeader}

      <div className="max-w-3xl mx-auto px-4 space-y-8 relative z-10">
        <section>
          <h2 className="text-xl font-serif font-bold mb-6 flex items-center gap-2" style={{ color: theme.textPrimary }}>
            <Calendar className="w-5 h-5" style={{ color: theme.accent }} /> 
            Próximos Agendamentos
          </h2>
          
          {futureBookings.length === 0 ? (
            <div className="p-8 text-center rounded-3xl border backdrop-blur-2xl shadow-2xl" style={{ backgroundColor: `color-mix(in srgb, ${theme.cardBg} 95%, transparent)`, borderColor: theme.cardBorder }}>
              <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center border" style={{ backgroundColor: theme.inputBg, borderColor: theme.border }}>
                <Calendar className="w-8 h-8 opacity-50" />
              </div>
              <p className="text-sm font-medium" style={{ color: theme.textSecondary }}>Você não tem nenhum agendamento futuro no momento.</p>
              <button
                onClick={() => navigate(getTenantPublicUrl(slug || '', tenant?.isDemo))}
                className="mt-6 px-6 py-3 rounded-2xl font-bold text-xs shadow-lg transition-transform hover:scale-105 active:scale-95 border"
                style={{ background: theme.accentGradient, color: theme.btnPrimaryText }}
              >
                Agendar Novo Horário
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {futureBookings.map((b: any) => (
                <div key={b.id} className="rounded-3xl p-6 shadow-[0_20px_50px_rgba(0,0,0,0.1)] md:shadow-[0_20px_50px_rgba(0,0,0,0.3)] border backdrop-blur-2xl transition-all hover:scale-[1.01]" style={{ backgroundColor: `color-mix(in srgb, ${theme.cardBg} 95%, transparent)`, borderColor: theme.cardBorder }}>
                  <div className="flex justify-between items-start mb-4 border-b pb-4" style={{ borderColor: theme.border }}>
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] font-mono font-bold tracking-widest px-2 py-0.5 rounded border" style={{ color: theme.textSecondary, borderColor: theme.border, backgroundColor: theme.inputBg }}>
                          #{b.order_number}
                        </span>
                      </div>
                      <h3 className="font-serif font-bold text-xl" style={{ color: theme.textPrimary }}>
                        {formatBookingServicesLabel(b, b.services?.name || 'Serviço')}
                      </h3>
                      <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                        com <strong>{b.professionals?.name || 'Profissional'}</strong>
                        {(b.duration_minutes || b.services?.duration_minutes)
                          ? ` • ${formatDuration(b.duration_minutes || b.services?.duration_minutes)}`
                          : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-serif font-extrabold text-2xl" style={{ color: theme.accent }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(b.amount_total)}
                      </p>
                      {b.payment_status === 'partial_paid' && Number(b.amount_paid) > 0 && (
                        <p className="text-[11px] font-medium mt-0.5" style={{ color: theme.textSecondary }}>
                          Pago: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(b.amount_paid))} • Falta:{' '}
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                            Math.max(0, Number(b.amount_due ?? (Number(b.amount_total || 0) - Number(b.amount_paid || 0))))
                          )}
                        </p>
                      )}
                      <div className="flex flex-col items-end gap-1 mt-1">
                        <span className="inline-block px-3 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase" style={{ backgroundColor: `${theme.accent}20`, color: theme.accent }}>
                          {b.status === 'confirmed' ? 'Confirmado' : b.status === 'pending' ? 'Pendente' : b.status}
                        </span>
                        {b.payment_status && (
                          <span
                            className="inline-block px-3 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase"
                            style={{
                              backgroundColor:
                                b.payment_status === 'paid' || b.payment_status === 'full_paid'
                                  ? '#10b98120'
                                  : b.payment_status === 'partial_paid'
                                    ? '#f59e0b20'
                                    : '#ef444420',
                              color:
                                b.payment_status === 'paid' || b.payment_status === 'full_paid'
                                  ? '#10b981'
                                  : b.payment_status === 'partial_paid'
                                    ? '#f59e0b'
                                    : '#ef4444',
                            }}
                          >
                            {b.payment_status === 'paid' || b.payment_status === 'full_paid'
                              ? 'Pago Integral'
                              : b.payment_status === 'partial_paid'
                                ? 'Sinal Pago'
                                : b.payment_status === 'refunded'
                                  ? 'Estornado'
                                  : b.payment_status === 'captured_as_fee'
                                    ? 'Taxa Retida'
                                    : b.payment_status === 'failed'
                                      ? 'Falha no Pagamento'
                                      : b.payment_status === 'pending'
                                        ? b.payment_mode === 'local'
                                          ? 'Pagar no Local'
                                          : 'Aguardando Pagamento'
                                        : b.payment_status}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex flex-col sm:flex-row gap-4 sm:items-center justify-between">
                    <div className="flex items-center gap-4 text-sm" style={{ color: theme.textPrimary }}>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4" style={{ color: theme.accent }} />
                        <span className="font-bold">{format(new Date(b.scheduled_at), "dd/MM/yyyy")}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-4 h-4" style={{ color: theme.accent }} />
                        <span className="font-bold">{format(new Date(b.scheduled_at), "HH:mm")}h</span>
                      </div>
                    </div>

                    <div className="flex gap-2 w-full sm:w-auto">
                      {/* ── Cancel Button: only show if salon allows AND status is cancellable ── */}
                      {settings?.allow_cancel && (b.status === 'pending' || b.status === 'confirmed') && (() => {
                        const sched = new Date(b.scheduled_at);
                        const freeCutoff = new Date(sched.getTime() - (settings.cancel_free_hours_before ?? 2) * 60 * 60 * 1000);
                        const isLate = new Date() > freeCutoff;
                        const hasFee = (settings.cancel_fee_percent ?? 0) > 0;
                        return (
                          <button
                            onClick={() => handleCancelClick(b)}
                            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors"
                            style={{
                              background: isLate && hasFee ? 'rgba(239,68,68,0.15)' : 'rgba(239,68,68,0.08)',
                              color: '#ef4444',
                              borderColor: 'rgba(239,68,68,0.25)',
                            }}
                          >
                            {isLate && hasFee ? `Cancelar (multa ${settings.cancel_fee_percent}%)` : 'Cancelar'}
                          </button>
                        );
                      })()}

                      {/* ── Reschedule Button: only show if salon allows, status is valid, and within deadline and limit ── */}
                      {settings?.allow_reschedule &&
                        (b.status === 'pending' || b.status === 'confirmed') &&
                        isWithinRescheduleDeadline(b) &&
                        hasReschedulesLeft(b) && (
                          <button
                            onClick={() => {
                              const currentBookingDay = startOfDay(new Date(b.scheduled_at));
                              const safeStartDay = isDateWithinBookingHorizon(currentBookingDay, maxAdvanceDays)
                                ? currentBookingDay
                                : startOfDay(new Date());
                              setRescheduleBooking(b);
                              setNewDate(safeStartDay);
                              setNewTime('');
                            }}
                            className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-bold transition-all hover:opacity-90 shadow-md"
                            style={{ background: theme.accentGradient, color: theme.btnPrimaryText, boxShadow: theme.shadowAccent }}
                          >
                            Reagendar
                          </button>
                        )}

                      {/* ── Deadline passed info (reschedule not allowed) ── */}
                      {settings?.allow_reschedule &&
                        (b.status === 'pending' || b.status === 'confirmed') &&
                        !isWithinRescheduleDeadline(b) && (
                          <span className="flex-1 sm:flex-none px-3 py-2.5 rounded-xl text-xs font-medium text-center" style={{ color: theme.textMuted, backgroundColor: theme.inputBg, border: `1px solid ${theme.border}` }}>
                            Prazo de reagendamento encerrado
                          </span>
                        )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="pt-4">
          <h2 className="text-xl font-serif font-bold mb-4 opacity-80" style={{ color: theme.textPrimary }}>Histórico Passado</h2>
          <div className="space-y-3">
            {pastBookings.map((b: any) => (
              <div key={b.id} className="rounded-2xl p-4 border opacity-75 flex items-center justify-between" style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}>
                <div>
                  <h4 className="font-bold text-sm" style={{ color: theme.textPrimary }}>
                    {formatBookingServicesLabel(b, b.services?.name || 'Serviço')}
                  </h4>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    {format(new Date(b.scheduled_at), "dd/MM/yyyy 'às' HH:mm")} • com {b.professionals?.name}
                    {(b.duration_minutes || b.services?.duration_minutes)
                      ? ` • ${formatDuration(b.duration_minutes || b.services?.duration_minutes)}`
                      : ''}
                  </p>
                </div>
                <span className="text-xs font-bold uppercase px-2.5 py-1 rounded-full border" style={{ borderColor: theme.border, color: theme.textSecondary }}>
                  {b.status === 'canceled' ? 'Cancelado' : b.status === 'completed' ? 'Concluído' : b.status}
                </span>
              </div>
            ))}
            {pastBookings.length === 0 && (
              <p className="text-xs" style={{ color: theme.textSecondary }}>Nenhum histórico passado encontrado.</p>
            )}
          </div>
        </section>
      </div>

      {/* Cancel Modal */}
      {bookingToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
          <div className="w-full max-w-md p-7 rounded-3xl shadow-2xl border" style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}>
            <h3 className="text-lg font-bold mb-4" style={{ color: theme.textPrimary }}>Cancelar Agendamento</h3>
            <p className="text-sm mb-6" style={{ color: theme.textSecondary }}>Tem certeza que deseja cancelar este agendamento?</p>
            
            {/* Warning Card for Penalty Math */}
            {(() => {
              const settings = storeData?.settings;
              if (!settings) return null;
              if (bookingToCancel.payment_status === 'refunded' || bookingToCancel.payment_mode === 'local') return null;
              const freeHoursBefore = settings.cancel_free_hours_before ?? 2;
              const scheduledDate = new Date(bookingToCancel.scheduled_at);
              const freeDeadlineDate = new Date(scheduledDate);
              freeDeadlineDate.setHours(freeDeadlineDate.getHours() - freeHoursBefore);

              const now = new Date();
              const isLate = now > freeDeadlineDate;
              const feePercent = settings.cancel_fee_percent ?? 0;

              if (isLate && feePercent > 0) {
                const amountPaid = Number(bookingToCancel.amount_paid || 0);
                const penalty = (amountPaid * feePercent) / 100;
                const refund = amountPaid - penalty;

                return (
                  <div className="mb-6 p-4 rounded-xl border flex flex-col gap-2" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: 'rgba(239, 68, 68, 0.3)' }}>
                    <div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-bold text-sm">
                      <AlertTriangle className="w-5 h-5 shrink-0" />
                      Aviso Legal: Cancelamento Tardio
                    </div>
                    <p className="text-xs text-red-600/90 dark:text-red-400/90 leading-relaxed">
                      Você está cancelando com menos de {freeHoursBefore}h de antecedência. De acordo com as políticas que você aceitou, uma multa de {feePercent}% será aplicada.
                    </p>
                    {amountPaid > 0 && (
                      <div className="mt-2 p-3 bg-red-500/10 rounded-lg text-xs font-medium text-red-700 dark:text-red-300">
                        <div className="flex justify-between mb-1">
                          <span>Valor Pago Antecipado:</span>
                          <span>R$ {amountPaid.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between mb-1">
                          <span>Multa Retida ({feePercent}%):</span>
                          <span>- R$ {penalty.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold pt-2 mt-2 border-t border-red-500/20">
                          <span>Seu Reembolso Final:</span>
                          <span>R$ {refund.toFixed(2)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              } else if (isLate) {
                return (
                  <div className="mb-6 p-4 rounded-xl border flex gap-3" style={{ background: 'rgba(245, 158, 11, 0.1)', borderColor: 'rgba(245, 158, 11, 0.3)' }}>
                    <AlertTriangle className="w-5 h-5 shrink-0 text-amber-500 mt-0.5" />
                    <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                      Você está cancelando em cima da hora, mas este estabelecimento <b>não cobra multa</b> por cancelamento tardio.
                    </p>
                  </div>
                );
              }
              return null;
            })()}

            <div className="mb-4">
              <label className="block text-xs font-bold uppercase mb-2" style={{ color: theme.textPrimary }}>Motivo do Cancelamento (opcional)</label>
              <textarea 
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full p-3.5 rounded-2xl border focus:ring-2 focus:outline-none transition-all text-sm font-sans"
                style={{ backgroundColor: theme.inputBg, borderColor: theme.inputBorder, color: theme.textPrimary, outlineColor: theme.accent }}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setBookingToCancel(null)}
                className="flex-1 py-3.5 rounded-2xl font-bold border text-xs transition-colors"
                style={{ borderColor: theme.border, color: theme.textPrimary }}
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleCancelConfirm}
                disabled={loading}
                className="flex-1 py-3.5 rounded-2xl font-bold text-xs flex justify-center items-center gap-2 transition-all hover:opacity-90 shadow-md bg-red-500 text-white"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Confirmar Cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleBooking && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-md">
          <div className="w-full h-[85dvh] sm:h-auto max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] sm:max-w-md p-6 rounded-t-3xl sm:rounded-3xl shadow-2xl border flex flex-col bg-white" style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}>
            <div className="flex justify-between items-center mb-6 shrink-0">
              <div>
                <h3 className="text-2xl font-serif font-bold" style={{ color: theme.textPrimary }}>Reagendar</h3>
                <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                  {formatBookingServicesLabel(rescheduleBooking, rescheduleBooking.services?.name || 'Serviço')}
                  {getBookingTotalDuration(rescheduleBooking) > 0
                    ? ` • ${formatDuration(getBookingTotalDuration(rescheduleBooking))}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleBooking(null)}
                aria-label="Fechar"
                className="p-2 rounded-full hover:bg-black/5 shrink-0 cursor-pointer"
                style={{ color: theme.textPrimary }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto no-scrollbar space-y-6">
              {/* Data */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-widest flex items-center gap-2" style={{ color: theme.textSecondary }}>
                    <Calendar className="w-4 h-4" /> Nova Data
                  </h4>
                </div>
                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                  {availableDays.map((day) => {
                    const isSelected = newDate && format(newDate, 'yyyy-MM-dd') === format(day.date, 'yyyy-MM-dd');
                    return (
                      <button
                        key={day.date.getTime()}
                        type="button"
                        disabled={!day.isOpen}
                        onClick={() => { setNewDate(day.date); setNewTime(''); }}
                        className="flex-shrink-0 w-[4.5rem] p-3 rounded-2xl border flex flex-col items-center justify-center transition-all relative overflow-hidden"
                        style={{
                          backgroundColor: isSelected ? theme.accent : theme.inputBg,
                          borderColor: isSelected ? theme.accent : theme.inputBorder,
                          color: isSelected ? theme.btnPrimaryText : day.isOpen ? theme.textPrimary : theme.textMuted,
                          opacity: day.isOpen ? 1 : 0.4,
                        }}
                      >
                        <span className="text-[10px] font-medium uppercase tracking-wider mb-1 opacity-80">{format(day.date, 'EEE', { locale: ptBR })}</span>
                        <span className="text-xl font-bold font-serif">{format(day.date, 'dd')}</span>
                        <span className="text-[9px] uppercase font-semibold mt-0.5 opacity-75">{format(day.date, 'MMM', { locale: ptBR })}</span>
                        {isSelected && <div className="absolute inset-0 bg-white/20" />}
                      </button>
                    );
                  })}
                  {horizonData.hasMore && (
                    <button
                      type="button"
                      onClick={() => setVisibleDaysLimit((prev) => prev + CAROUSEL_LOAD_MORE_STEP)}
                      className="flex-shrink-0 px-3.5 p-3 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all"
                      style={{
                        backgroundColor: theme.inputBg,
                        borderColor: theme.inputBorder,
                        color: theme.accent,
                      }}
                    >
                      <Plus className="w-4 h-4" />
                      <span className="text-[9px] font-bold uppercase tracking-wider whitespace-nowrap">Mais datas</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Horários */}
              <AnimatePresence mode="popLayout">
                {newDate && (
                  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                    <h4 className="text-xs font-bold uppercase tracking-widest mb-3 flex items-center gap-2" style={{ color: theme.textSecondary }}>
                      <Clock className="w-4 h-4" /> Novo Horário
                    </h4>
                    {visibleSlots.length > 0 ? (
                      <div className="grid grid-cols-3 gap-2">
                        {visibleSlots.map((slot) => {
                          if (!slot.available) {
                            return (
                              <button
                                key={slot.time}
                                disabled
                                className="p-3 rounded-xl border text-sm font-bold font-sans opacity-40 cursor-not-allowed line-through"
                                style={{
                                  backgroundColor: 'transparent',
                                  borderColor: theme.inputBorder,
                                  color: theme.textMuted,
                                }}
                              >
                                {slot.time}
                              </button>
                            );
                          }

                          return (
                            <button
                              key={slot.time}
                              onClick={() => setNewTime(slot.time)}
                              className="p-3 rounded-xl border text-sm font-bold font-sans transition-all relative overflow-hidden"
                              style={{
                                backgroundColor: newTime === slot.time ? theme.accent : theme.inputBg,
                                borderColor: newTime === slot.time ? theme.accent : theme.inputBorder,
                                color: newTime === slot.time ? theme.btnPrimaryText : theme.textPrimary,
                              }}
                            >
                              {slot.time}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-6 rounded-2xl border text-center" style={{ backgroundColor: theme.inputBg, borderColor: theme.border }}>
                        <p className="text-sm font-medium" style={{ color: theme.textSecondary }}>Nenhum horário livre.</p>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Ações */}
            <div className="pt-4 mt-auto border-t" style={{ borderColor: theme.border }}>
              <button
                onClick={() => handleRescheduleSubmit()}
                disabled={loading || !newDate || !newTime}
                className="w-full py-4 rounded-2xl font-bold text-sm flex justify-center items-center gap-2 transition-all disabled:opacity-50"
                style={{ background: theme.accentGradient, color: theme.btnPrimaryText, boxShadow: theme.shadowAccent }}
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Confirmar Reagendamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

