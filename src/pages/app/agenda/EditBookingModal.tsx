import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, Check, Calendar, Clock, Scissors, User, Plus } from 'lucide-react';
import { format, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import { useBookingsByDay, type Booking, type CreateBookingInput } from '../../../hooks/useBookings';
import type { Service } from '../../../hooks/useServices';
import { useTheme } from '../../../contexts/ThemeContext';
import { generateAvailableSlots, resolveEffectiveBusinessHoursForDate } from '../../../lib/availability';
import { formatBookingServicesLabel, getBookingServiceItems, formatDurationCompact } from '../../../lib/bookingServices';
import {
  buildHorizonDateList,
  CAROUSEL_LOAD_MORE_STEP,
  INITIAL_CAROUSEL_DAYS_CAP,
  isDateWithinBookingHorizon,
  isSameCalendarDate,
  sanitizeHexColor,
} from '../../../lib/bookingHorizon';
import {
  useTenantAvailabilityMeta,
  useTenantBookingHorizon,
  useTenantDayBlocks,
} from '../../../hooks/useBookingHorizon';
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll';

interface Props {
  tenantId: string;
  booking: Booking;
  services: Service[];
  professionals: any[];
  businessHours: any[];
  onClose: () => void;
  onSave: (fields: Partial<CreateBookingInput> & { id: string }) => Promise<void>;
  isLoading?: boolean;
}

const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0 });

export default function EditBookingModal({
  tenantId,
  booking,
  services,
  professionals,
  businessHours,
  onClose,
  onSave,
  isLoading,
}: Props) {
  useLockBodyScroll(true);

  const { theme } = useTheme();
  const { maxAdvanceDays } = useTenantBookingHorizon(tenantId);
  const { data: availabilityMeta } = useTenantAvailabilityMeta(tenantId);

  const initialDate = useMemo(() => new Date(booking.scheduled_at), [booking.scheduled_at]);
  const initialCalendarDay = useMemo(() => startOfDay(initialDate), [initialDate]);
  const initialTimeStr = useMemo(() => format(initialDate, 'HH:mm'), [initialDate]);

  const [selectedService, setSelectedService] = useState<Service | null>(() => {
    return services.find((s) => s.id === booking.service_id) || (booking.service as any) || null;
  });

  const [selectedPro, setSelectedPro] = useState<any | null>(() => {
    if (!booking.professional_id) return null;
    return professionals.find((p) => p.id === booking.professional_id) || (booking.professional as any) || null;
  });

  const [selectedDate, setSelectedDate] = useState<Date>(initialCalendarDay);
  const [selectedTime, setSelectedTime] = useState<string | null>(initialTimeStr);
  const [visibleDaysLimit, setVisibleDaysLimit] = useState(INITIAL_CAROUSEL_DAYS_CAP);
  const [notes, setNotes] = useState(booking.notes || '');
  const [error, setError] = useState<string | null>(null);

  const { data: dayBookings = [] } = useBookingsByDay(tenantId, selectedDate);
  const { data: dayBlocks = [] } = useTenantDayBlocks(tenantId, selectedDate);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const horizonData = useMemo(
    () =>
      buildHorizonDateList({
        maxAdvanceDays,
        visibleCount: visibleDaysLimit,
        selectedDate,
        preserveExtraDate: initialCalendarDay,
      }),
    [maxAdvanceDays, visibleDaysLimit, selectedDate, initialCalendarDay]
  );

  const availableDays = horizonData.dates;

  const serviceItems = useMemo(() => getBookingServiceItems(booking), [booking]);
  const isMultiService = serviceItems.length > 1;

  const multiServiceObjects = useMemo(() => {
    if (!isMultiService) return [];
    return serviceItems.map((it) => {
      const cat = services.find((s) => s.id === it.service_id);
      return {
        id: it.service_id,
        name: it.service_name,
        price: it.price,
        duration_minutes: it.duration_minutes || cat?.duration_minutes || 30,
        buffer_minutes: it.buffer_minutes ?? cat?.buffer_minutes ?? 0,
      };
    });
  }, [isMultiService, serviceItems, services]);

  const activeOrCurrentProfessionals = useMemo(() => {
    let list = professionals.filter(
      (p) => (p.active !== false && (!p.status || p.status === 'active')) || p.id === booking.professional_id
    );
    if (booking.professional_id && !list.some((p: any) => p.id === booking.professional_id) && booking.professional) {
      list = [...list, { ...booking.professional, id: booking.professional_id }];
    }
    const proServices = availabilityMeta?.professionalServices ?? [];
    const requiredServiceIds = isMultiService
      ? multiServiceObjects.map((s) => s.id).filter(Boolean)
      : selectedService
        ? [selectedService.id]
        : [];
    if (requiredServiceIds.length > 0 && proServices.length > 0) {
      const proIdsWithAnyMapping = [...new Set(proServices.map((ps: any) => ps.professional_id))];
      list = list.filter((p: any) => {
        if (p.id === booking.professional_id) return true;
        if (!proIdsWithAnyMapping.includes(p.id)) return true;
        const linkedForPro = new Set(
          proServices
            .filter((ps: any) => ps.professional_id === p.id)
            .map((ps: any) => ps.service_id)
        );
        return requiredServiceIds.every((sid) => linkedForPro.has(sid));
      });
    }
    return list;
  }, [professionals, booking.professional_id, booking.professional, selectedService, isMultiService, multiServiceObjects, availabilityMeta?.professionalServices]);

  const isDateAllowedForEdit = (d: Date) =>
    isSameCalendarDate(d, initialCalendarDay) || isDateWithinBookingHorizon(d, maxAdvanceDays);

  const rawSlots = useMemo(() => {
    if (!selectedService && !isMultiService) return [];
    if (!isDateAllowedForEdit(selectedDate)) return [];

    const otherBookings = dayBookings.filter((b) => b.id !== booking.id);
    const effectiveServices = isMultiService ? multiServiceObjects : [selectedService!];

    return generateAvailableSlots(
      selectedDate,
      effectiveServices[0],
      selectedPro ? selectedPro.id : 'any',
      activeOrCurrentProfessionals,
      services,
      businessHours,
      availabilityMeta?.professionalWorkingHours ?? [],
      dayBlocks,
      otherBookings,
      availabilityMeta?.professionalServices ?? [],
      effectiveServices,
      (booking.service_location as 'instore' | 'home') || 'instore',
      null,
      undefined,
      availabilityMeta?.specialBusinessHours ?? []
    );
  }, [
    selectedService,
    isMultiService,
    multiServiceObjects,
    booking.service_location,
    selectedDate,
    selectedPro,
    activeOrCurrentProfessionals,
    services,
    businessHours,
    availabilityMeta,
    dayBlocks,
    dayBookings,
    booking.id,
    maxAdvanceDays,
    initialCalendarDay,
  ]);

  const timeSlots = useMemo(() => {
    const free = rawSlots.filter((s) => s.available).map((s) => s.time);
    // Se o usuário estiver na data original do agendamento, garante que o horário original permaneça selecionável
    if (isSameCalendarDate(selectedDate, initialCalendarDay) && !free.includes(initialTimeStr)) {
      return [...free, initialTimeStr].sort();
    }
    return free;
  }, [rawSlots, selectedDate, initialCalendarDay, initialTimeStr]);

  const handleSave = async () => {
    if (!selectedService || !selectedTime) {
      setError('Selecione o serviço e o horário.');
      return;
    }
    if (!isDateAllowedForEdit(selectedDate)) {
      setError('A nova data selecionada está fora da antecedência máxima configurada.');
      return;
    }
    setError(null);
    try {
      const [h, m] = selectedTime.split(':').map(Number);
      const scheduledAt = new Date(selectedDate);
      scheduledAt.setHours(h, m, 0, 0);

      let resolvedPro = selectedPro;
      if (!resolvedPro) {
        const chosenSlot = rawSlots.find((s) => s.time === selectedTime && s.available);
        if (chosenSlot?.availableProIds?.length) {
          const pickedId = chosenSlot.availableProIds[0];
          resolvedPro = activeOrCurrentProfessionals.find((p) => p.id === pickedId) ?? null;
        } else if (activeOrCurrentProfessionals.length > 0) {
          resolvedPro = activeOrCurrentProfessionals[0];
        }
      }

      const safeProColor = sanitizeHexColor(resolvedPro?.agenda_color, theme.accent);

      const isUnchangedService = isMultiService || selectedService.id === booking.service_id;

      await onSave({
        id: booking.id,
        service_id: isMultiService ? booking.service_id : selectedService.id,
        professional_id: resolvedPro?.id ?? null,
        scheduled_at: scheduledAt.toISOString(),
        duration_minutes: isMultiService ? booking.duration_minutes : selectedService.duration_minutes,
        buffer_minutes: isMultiService ? booking.buffer_minutes : selectedService.buffer_minutes,
        amount_total: isUnchangedService ? booking.amount_total : selectedService.price,
        pro_color: safeProColor,
        notes: notes.trim() || undefined,
      });

      onClose();
    } catch (err: any) {
      console.error('Erro ao atualizar agendamento:', err);
      const msg = err?.message || err?.error_description || 'Erro ao reagendar. Tente novamente.';
      setError(msg);
    }
  };

  return createPortal(
    <div
      className="fixed inset-x-0 top-16 bottom-0 md:inset-0 z-[100] flex items-end md:items-center justify-center pt-6 md:p-4 backdrop-blur-md"
      style={{ background: 'var(--glass-overlay-scrim, rgba(15, 23, 42, 0.24))' }}
    >
      <div
        className="relative w-full max-w-lg md:rounded-[30px] rounded-t-[30px] flex flex-col h-full max-h-full md:h-auto md:max-h-[90dvh] overflow-hidden"
        style={{
          background: 'var(--glass-surface-strong, var(--theme-card-bg))',
          backdropFilter: 'var(--glass-backdrop-strong, saturate(195%) blur(30px) brightness(1.06))',
          WebkitBackdropFilter: 'var(--glass-backdrop-strong, saturate(195%) blur(30px) brightness(1.06))',
          border: '1px solid var(--glass-border, var(--theme-border))',
          boxShadow: 'var(--glass-specular), var(--glass-shadow-float)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Handle bar (mobile) */}
        <div className="flex justify-center pt-3 pb-1 md:hidden shrink-0">
          <div className="w-12 h-1.5 rounded-full opacity-45" style={{ background: 'var(--theme-text-secondary)' }} />
        </div>

        {/* Header */}
        <div
          className="px-6 py-4 sm:p-6 sm:pb-4 shrink-0 border-b"
          style={{ borderColor: 'var(--glass-border-subtle, var(--theme-border))' }}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider opacity-60" style={{ color: 'var(--theme-text-secondary)' }}>
                Reagendamento #{booking.order_number}
              </p>
              <h2 className="font-serif text-xl sm:text-2xl font-bold mt-0.5" style={{ color: 'var(--theme-text-primary)' }}>
                Editar Agendamento
              </h2>
              <p className="text-xs mt-0.5 sm:mt-1 font-medium opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                Cliente:{' '}
                <span className="font-bold" style={{ color: 'var(--theme-text-primary)' }}>
                  {booking.customer?.name}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
              style={{ color: 'var(--theme-text-secondary)' }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto overscroll-contain flex-1 space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl text-xs font-semibold bg-red-500/10 border border-red-500/20 text-red-500">
              {error}
            </div>
          )}

          {/* 1. Serviço */}
          <div>
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-2.5 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
              <Scissors className="w-3.5 h-3.5" /> {isMultiService ? `Serviços Combinados (${serviceItems.length})` : 'Serviço Selecionado'}
            </label>
            {isMultiService ? (
              <div
                className="p-3.5 rounded-xl border space-y-2"
                style={{
                  borderColor: 'var(--theme-accent)',
                  background: 'var(--theme-calendar-available-bg)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-xs sm:text-sm truncate" style={{ color: 'var(--theme-text-primary)' }}>
                    {formatBookingServicesLabel(booking)}
                  </p>
                  <span className="font-bold text-xs shrink-0" style={{ color: 'var(--theme-accent)' }}>
                    {fmt.format(booking.amount_total)}
                  </span>
                </div>
                <p className="text-[11px] opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                  Duração total: {formatDurationCompact(booking.duration_minutes)}
                  {booking.buffer_minutes > 0 ? ` + ${booking.buffer_minutes}m buffer` : ''}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {services
                  .filter((s) => s.active || s.id === booking.service_id)
                  .map((svc) => {
                    const isSelected = selectedService?.id === svc.id;
                    return (
                      <div
                        key={svc.id}
                        onClick={() => {
                          setSelectedService(svc);
                          if (!isSameCalendarDate(selectedDate, initialCalendarDay)) {
                            setSelectedTime(null);
                          }
                        }}
                        className="flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all"
                        style={{
                          borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                          background: isSelected ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                        }}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-xs truncate" style={{ color: 'var(--theme-text-primary)' }}>
                            {svc.name}
                          </p>
                          <p className="text-[11px] opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                            {svc.duration_minutes} min {svc.buffer_minutes > 0 ? `+ ${svc.buffer_minutes}m buffer` : ''}
                          </p>
                        </div>
                        <span className="font-bold text-xs shrink-0" style={{ color: 'var(--theme-accent)' }}>
                          {fmt.format(svc.price)}
                        </span>
                        <div
                          className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0"
                          style={{
                            borderColor: isSelected ? 'transparent' : 'var(--theme-border)',
                            background: isSelected ? 'var(--theme-accent)' : 'transparent',
                          }}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 text-white" />}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* 2. Profissional */}
          <div>
            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-2.5 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
              <User className="w-3.5 h-3.5" /> Profissional Responsável
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div
                onClick={() => setSelectedPro(null)}
                className="flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all"
                style={{
                  borderColor: selectedPro === null ? 'var(--theme-accent)' : 'var(--theme-border)',
                  background: selectedPro === null ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                }}
              >
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                  style={{ background: 'var(--theme-border)', color: 'var(--theme-text-secondary)' }}
                >
                  ?
                </div>
                <div className="truncate flex-1">
                  <p className="text-xs font-semibold truncate" style={{ color: 'var(--theme-text-primary)' }}>
                    Qualquer um
                  </p>
                </div>
              </div>

              {activeOrCurrentProfessionals.map((pro) => {
                const isSelected = selectedPro?.id === pro.id;
                const proHex = sanitizeHexColor(pro.agenda_color, theme.accent);
                return (
                  <div
                    key={pro.id}
                    onClick={() => setSelectedPro(pro)}
                    className="flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all"
                    style={{
                      borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                      background: isSelected ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                    }}
                  >
                    <div
                      className="w-7 h-7 rounded-full overflow-hidden flex items-center justify-center font-bold text-[10px] shrink-0"
                      style={{ background: `${proHex}25`, color: proHex }}
                    >
                      {pro.photo_url ? (
                        <img src={pro.photo_url} alt={pro.name} className="w-full h-full object-cover" />
                      ) : (
                        pro.name.substring(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="truncate flex-1">
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--theme-text-primary)' }}>
                        {pro.name}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Data & Horário */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
                <Calendar className="w-3.5 h-3.5" /> Escolha o Novo Dia
              </label>
              {(maxAdvanceDays === null || maxAdvanceDays > 15) && (
                <label
                  className="relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer"
                  style={{
                    borderColor: 'var(--theme-border)',
                    background: 'var(--theme-bg-hover)',
                    color: 'var(--theme-accent)',
                  }}
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>Escolher data</span>
                  <input
                    type="date"
                    min={horizonData.minDateISO}
                    max={horizonData.maxDateISO}
                    value={format(selectedDate, 'yyyy-MM-dd')}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const [yy, mm, dd] = e.target.value.split('-').map(Number);
                      const picked = startOfDay(new Date(yy, mm - 1, dd));
                      if (!isDateAllowedForEdit(picked)) return;
                      setSelectedDate(picked);
                      setSelectedTime(null);
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>
              )}
            </div>

            <div className="flex gap-2 overflow-x-auto pb-2">
              {availableDays.map((day) => {
                const dayHours = resolveEffectiveBusinessHoursForDate(
                  day,
                  businessHours,
                  availabilityMeta?.specialBusinessHours ?? []
                );
                const isOriginalDay = isSameCalendarDate(day, initialCalendarDay);
                const isOpen = (dayHours?.is_open || isOriginalDay) && isDateAllowedForEdit(day);
                const isSelected = format(day, 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd');
                return (
                  <button
                    key={day.toISOString()}
                    type="button"
                    onClick={() => {
                      if (isOpen) {
                        setSelectedDate(day);
                        setSelectedTime(isOriginalDay ? initialTimeStr : null);
                      }
                    }}
                    disabled={!isOpen}
                    className="flex flex-col items-center gap-0.5 px-3 py-2.5 rounded-xl border text-xs font-bold shrink-0 min-w-[52px] transition-all cursor-pointer disabled:opacity-40"
                    style={{
                      borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                      background: isSelected ? 'var(--theme-accent)' : isOpen ? 'var(--theme-bg-hover)' : 'transparent',
                      color: isSelected
                        ? 'var(--theme-btn-primary-text)'
                        : isOpen
                          ? 'var(--theme-text-primary)'
                          : 'var(--theme-text-secondary)',
                    }}
                  >
                    <span className="text-[10px] opacity-70 font-semibold">{format(day, 'EEE', { locale: ptBR })}</span>
                    <span className="text-sm font-bold leading-tight">{format(day, 'd')}</span>
                    <span className="text-[9px] uppercase opacity-70">{format(day, 'MMM', { locale: ptBR })}</span>
                  </button>
                );
              })}
              {horizonData.hasMore && (
                <button
                  type="button"
                  onClick={() => setVisibleDaysLimit((prev) => prev + CAROUSEL_LOAD_MORE_STEP)}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl border text-xs font-bold shrink-0 transition-all cursor-pointer"
                  style={{
                    borderColor: 'var(--theme-border)',
                    background: 'var(--theme-bg-hover)',
                    color: 'var(--theme-accent)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="text-[9px] uppercase whitespace-nowrap">Mais datas</span>
                </button>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mt-4 mb-2.5 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
              <Clock className="w-3.5 h-3.5" /> Horário Disponível
            </label>
            {timeSlots.length === 0 ? (
              <p className="text-xs text-center py-4 opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                Nenhum horário disponível para esta data ou profissional.
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-2 max-h-40 overflow-y-auto pr-1">
                {timeSlots.map((time) => {
                  const isSelected = selectedTime === time;
                  return (
                    <button
                      key={time}
                      type="button"
                      onClick={() => setSelectedTime(time)}
                      className="py-2 px-2 text-xs font-bold rounded-lg border transition-all text-center cursor-pointer"
                      style={{
                        borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                        background: isSelected ? 'var(--theme-accent)' : 'var(--theme-bg-hover)',
                        color: isSelected ? 'var(--theme-btn-primary-text)' : 'var(--theme-text-primary)',
                      }}
                    >
                      {time}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Observações */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-2 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
              Observações (Opcional)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Ex: Cliente prefere tesoura, corte rápido..."
              className="w-full px-3 py-2 rounded-xl text-xs border outline-none resize-none transition-colors"
              style={{
                borderColor: 'var(--theme-border)',
                background: 'var(--theme-bg-hover)',
                color: 'var(--theme-text-primary)',
              }}
            />
          </div>
        </div>

        {/* Footer */}
        <div
          className="p-4 px-6 border-t flex items-center justify-between gap-3 shrink-0"
          style={{
            borderColor: 'var(--glass-border-subtle, var(--theme-border))',
            background: 'var(--glass-surface-subtle, transparent)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text-secondary)',
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isLoading || !selectedService || !selectedTime}
            className="flex-1 py-3 px-4 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            style={{
              background: 'var(--theme-accent)',
              color: 'var(--theme-btn-primary-text)',
            }}
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Confirmar Reagendamento
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
