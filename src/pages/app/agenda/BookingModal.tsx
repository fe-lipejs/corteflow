import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Loader2,
  Check,
  Search,
  Clock,
  Calendar,
  Plus,
  PlusCircle,
  ChevronRight,
  Scissors,
  AlertTriangle,
} from 'lucide-react';
import { format, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import { supabase } from '../../../integrations/supabase/client';
import { useBookingsByDay, type CreateBookingInput } from '../../../hooks/useBookings';
import type { Service } from '../../../hooks/useServices';
import { useTheme } from '../../../contexts/ThemeContext';
import {
  generateAvailableSlots,
  resolveEffectiveBusinessHoursForDate,
  buildSequentialServiceSchedule,
  validateMultiServiceSequenceAtTime,
} from '../../../lib/availability';
import { formatDurationCompact } from '../../../lib/bookingServices';
import {
  buildHorizonDateList,
  CAROUSEL_LOAD_MORE_STEP,
  INITIAL_CAROUSEL_DAYS_CAP,
  isDateWithinBookingHorizon,
  sanitizeHexColor,
} from '../../../lib/bookingHorizon';
import {
  useTenantAvailabilityMeta,
  useTenantBookingHorizon,
  useTenantDayBlocks,
} from '../../../hooks/useBookingHorizon';
import { formatBrPhoneMask, validateBrPhone } from '../../../lib/phoneValidation';
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll';

interface Props {
  tenantId: string;
  services: Service[];
  professionals: any[];
  businessHours: any[];
  initialDate?: Date;
  onClose: () => void;
  onCreate: (input: CreateBookingInput) => Promise<void>;
  isLoading?: boolean;
}

const fmt = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
});

export default function BookingModal({
  tenantId,
  services,
  professionals,
  businessHours,
  initialDate,
  onClose,
  onCreate,
  isLoading,
}: Props) {
  useLockBodyScroll(true);

  const { theme } = useTheme();
  const { maxAdvanceDays } = useTenantBookingHorizon(tenantId);
  const { data: availabilityMeta } = useTenantAvailabilityMeta(tenantId);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [additionalServices, setAdditionalServices] = useState<Service[]>([]);
  const [showAddServicePicker, setShowAddServicePicker] = useState(false);
  const [addServiceSearch, setAddServiceSearch] = useState('');
  const [addServiceFeedback, setAddServiceFeedback] = useState<string | null>(null);

  const [selectedPro, setSelectedPro] = useState<any | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const today = startOfDay(new Date());
    if (!initialDate) return today;
    return isDateWithinBookingHorizon(initialDate, maxAdvanceDays) ? startOfDay(initialDate) : today;
  });
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [visibleDaysLimit, setVisibleDaysLimit] = useState(INITIAL_CAROUSEL_DAYS_CAP);

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState<any[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'local' | 'pix' | 'card'>('local');
  const [confirmationStatus, setConfirmationStatus] = useState<'confirmed' | 'pending'>('confirmed');
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New Customer Form State
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [missingField, setMissingField] = useState<
    'customer_search' | 'customer_name' | 'customer_phone' | 'customer_both' | null
  >(null);

  const customerSearchInputRef = useRef<HTMLInputElement>(null);
  const newCustomerNameInputRef = useRef<HTMLInputElement>(null);
  const newCustomerPhoneInputRef = useRef<HTMLInputElement>(null);

  const activeCatalogServices = useMemo(
    () => services.filter((s) => s && s.active !== false),
    [services]
  );

  const selectedServicesList = useMemo(
    () => (selectedService ? [selectedService, ...additionalServices] : []),
    [selectedService, additionalServices]
  );

  const totalPrice = useMemo(
    () => selectedServicesList.reduce((acc, s) => acc + Number(s?.price || 0), 0),
    [selectedServicesList]
  );

  const totalDurationMinutes = useMemo(
    () =>
      selectedServicesList.reduce((acc, s, idx) => {
        const dur = Number(s?.duration_minutes) || 30;
        const interBuf = idx < selectedServicesList.length - 1 ? Number(s?.buffer_minutes || 0) : 0;
        return acc + dur + interBuf;
      }, 0),
    [selectedServicesList]
  );

  const finalBufferMinutes = useMemo(
    () =>
      selectedServicesList.length > 0
        ? Number(selectedServicesList[selectedServicesList.length - 1]?.buffer_minutes || 0)
        : 0,
    [selectedServicesList]
  );

  const allServicesLabel = useMemo(
    () => selectedServicesList.map((s) => s.name).filter(Boolean).join(' + '),
    [selectedServicesList]
  );

  const sequentialSchedule = useMemo(() => {
    if (!selectedDate || !selectedTime || selectedServicesList.length === 0) return null;
    return buildSequentialServiceSchedule(selectedDate, selectedTime, selectedServicesList);
  }, [selectedDate, selectedTime, selectedServicesList]);

  // Caso o limite carregue/atualize e a data inicial esteja fora do horizonte permitido, ajusta para hoje
  useEffect(() => {
    if (!isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) {
      setSelectedDate(startOfDay(new Date()));
      setSelectedTime(null);
    }
  }, [selectedDate, maxAdvanceDays]);

  const { data: dayBookings = [] } = useBookingsByDay(tenantId, selectedDate);
  const { data: dayBlocks = [] } = useTenantDayBlocks(tenantId, selectedDate);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddServicePicker) {
          e.stopPropagation();
          setShowAddServicePicker(false);
          setAddServiceFeedback(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, showAddServicePicker]);

  // Search customers
  useEffect(() => {
    if (customerSearch.length < 2) {
      setCustomerResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingCustomers(true);
      const { data } = await supabase
        .from('customers')
        .select('id, name, phone')
        .eq('tenant_id', tenantId)
        .or(`name.ilike.%${customerSearch}%,phone.ilike.%${customerSearch}%`)
        .limit(8);
      setCustomerResults(data ?? []);
      setSearchingCustomers(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [customerSearch, tenantId]);

  const horizonData = useMemo(
    () =>
      buildHorizonDateList({
        maxAdvanceDays,
        visibleCount: visibleDaysLimit,
        selectedDate,
      }),
    [maxAdvanceDays, visibleDaysLimit, selectedDate]
  );

  const availableDays = horizonData.dates;

  // Se o dia selecionado inicialmente estiver fechado (no horário padrão ou especial), avança para o primeiro dia aberto
  useEffect(() => {
    if (!businessHours || businessHours.length === 0 || !availabilityMeta) return;
    const currentEff = resolveEffectiveBusinessHoursForDate(
      selectedDate,
      businessHours,
      availabilityMeta.specialBusinessHours ?? []
    );
    if (currentEff && !currentEff.is_open) {
      const firstOpenDay = horizonData.dates.find((d) => {
        const eff = resolveEffectiveBusinessHoursForDate(
          d,
          businessHours,
          availabilityMeta.specialBusinessHours ?? []
        );
        return eff?.is_open === true;
      });
      if (firstOpenDay) {
        setSelectedDate(firstOpenDay);
        setSelectedTime(null);
      }
    }
  }, [businessHours, availabilityMeta, selectedDate, horizonData.dates]);

  const activeProfessionals = useMemo(() => {
    let list = professionals.filter((p) => p.active !== false && (!p.status || p.status === 'active'));
    const proServices = availabilityMeta?.professionalServices ?? [];
    if (selectedService && proServices.length > 0) {
      const allowedProIds = proServices
        .filter((ps: any) => ps.service_id === selectedService.id)
        .map((ps: any) => ps.professional_id);
      const proIdsWithAnyMapping = [...new Set(proServices.map((ps: any) => ps.professional_id))];
      list = list.filter((p: any) => {
        if (!proIdsWithAnyMapping.includes(p.id)) return true;
        return allowedProIds.includes(p.id);
      });
    }
    return list;
  }, [professionals, selectedService, availabilityMeta?.professionalServices]);

  // Se o profissional selecionado não executa o novo serviço principal escolhido, volta para "Qualquer profissional"
  useEffect(() => {
    if (selectedPro && !activeProfessionals.some((p) => p.id === selectedPro.id)) {
      setSelectedPro(null);
      setSelectedTime(null);
    }
  }, [selectedPro, activeProfessionals]);

  // Se o dono voltar à Etapa 2 e escolher um profissional específico que não realiza algum serviço adicional, remove o extra incompatível
  useEffect(() => {
    if (!selectedPro || additionalServices.length === 0) return;
    const proSvcs = availabilityMeta?.professionalServices ?? [];
    const linkedIds = proSvcs
      .filter((ps: any) => ps.professional_id === selectedPro.id)
      .map((ps: any) => ps.service_id);
    if (linkedIds.length === 0) return;
    const allowedSet = new Set(linkedIds);
    setAdditionalServices((prev) => {
      const next = prev.filter((s) => allowedSet.has(s.id));
      return next.length === prev.length ? prev : next;
    });
  }, [selectedPro, availabilityMeta?.professionalServices, additionalServices.length]);

  // Slots unificados via motor central generateAvailableSlots (considerando todos os serviços selecionados)
  const rawSlots = useMemo(() => {
    if (!selectedService || selectedServicesList.length === 0) return [];
    if (!isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) return [];

    return generateAvailableSlots(
      selectedDate,
      selectedService,
      selectedPro ? selectedPro.id : 'any',
      activeProfessionals,
      services,
      businessHours,
      availabilityMeta?.professionalWorkingHours ?? [],
      dayBlocks,
      dayBookings,
      availabilityMeta?.professionalServices ?? [],
      selectedServicesList,
      'instore',
      null,
      undefined,
      availabilityMeta?.specialBusinessHours ?? []
    );
  }, [
    selectedDate,
    selectedService,
    selectedServicesList,
    selectedPro,
    activeProfessionals,
    services,
    businessHours,
    availabilityMeta,
    dayBlocks,
    dayBookings,
    maxAdvanceDays,
  ]);

  const availableSlots = useMemo(
    () => rawSlots.filter((s) => s.available).map((s) => s.time),
    [rawSlots]
  );

  // Se o dono clicou num horário específico da grade (initialDate), pré-seleciona o slot daquela hora
  useEffect(() => {
    if (!initialDate || selectedTime || availableSlots.length === 0) return;
    const sameDay = format(initialDate, 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd');
    if (!sameDay) return;
    const targetPrefix = `${String(initialDate.getHours()).padStart(2, '0')}:`;
    const match = availableSlots.find((s) => s.startsWith(targetPrefix));
    if (match) {
      setSelectedTime(match);
    }
  }, [initialDate, selectedDate, availableSlots, selectedTime]);

  const currentMultiServiceValidation = useMemo(() => {
    if (!selectedDate || !selectedTime || selectedServicesList.length === 0) return null;
    return validateMultiServiceSequenceAtTime({
      date: selectedDate,
      startTime: selectedTime,
      services: selectedServicesList,
      professionalId: selectedPro ? selectedPro.id : 'any',
      professionals: activeProfessionals,
      allServices: services,
      businessHours,
      proWorkingHours: availabilityMeta?.professionalWorkingHours ?? [],
      blockedTimes: dayBlocks,
      existingBookings: dayBookings,
      proServices: availabilityMeta?.professionalServices ?? [],
      serviceLocation: 'instore',
      specialBusinessHours: availabilityMeta?.specialBusinessHours ?? [],
    });
  }, [
    selectedDate,
    selectedTime,
    selectedServicesList,
    selectedPro,
    activeProfessionals,
    services,
    businessHours,
    availabilityMeta,
    dayBlocks,
    dayBookings,
  ]);

  const totalExtraCatalogCount = useMemo(() => {
    if (!selectedService) return 0;
    return activeCatalogServices.filter((s) => s.id !== selectedService.id).length;
  }, [selectedService, activeCatalogServices]);

  const candidateAdditionalServices = useMemo(() => {
    if (!selectedService || !selectedDate || !selectedTime) return [];
    const addedIds = new Set(additionalServices.map((s) => s.id));
    const searchLower = addServiceSearch.trim().toLowerCase();

    return activeCatalogServices
      .filter((s) => {
        if (s.id === selectedService.id) return false;
        if (searchLower && !String(s.name || '').toLowerCase().includes(searchLower)) return false;
        return true;
      })
      .map((candidate) => {
        const isAdded = addedIds.has(candidate.id);
        const validation = isAdded
          ? { valid: true, eligibleProIds: [] as string[] }
          : validateMultiServiceSequenceAtTime({
            date: selectedDate,
            startTime: selectedTime,
            services: [...selectedServicesList, candidate],
            professionalId: selectedPro ? selectedPro.id : 'any',
            professionals: activeProfessionals,
            allServices: services,
            businessHours,
            proWorkingHours: availabilityMeta?.professionalWorkingHours ?? [],
            blockedTimes: dayBlocks,
            existingBookings: dayBookings,
            proServices: availabilityMeta?.professionalServices ?? [],
            serviceLocation: 'instore',
            specialBusinessHours: availabilityMeta?.specialBusinessHours ?? [],
          });
        return { service: candidate, isAdded, validation };
      })
      .sort((a, b) => Number(b.isAdded || b.validation.valid) - Number(a.isAdded || a.validation.valid));
  }, [
    selectedService,
    selectedDate,
    selectedTime,
    additionalServices,
    selectedServicesList,
    activeCatalogServices,
    addServiceSearch,
    selectedPro,
    activeProfessionals,
    services,
    businessHours,
    availabilityMeta,
    dayBlocks,
    dayBookings,
  ]);

  const handleTryAddAdditionalService = (
    candidate: Service,
    validation: { valid: boolean; message?: string }
  ) => {
    setError(null);
    if (additionalServices.length >= 5) {
      setAddServiceFeedback('Limite máximo de 5 serviços extras neste agendamento.');
      return;
    }
    if (!validation.valid) {
      setAddServiceFeedback(
        validation.message ||
        'Essa combinação ultrapassa o horário disponível. Escolha outro horário ou remova o serviço adicional.'
      );
      return;
    }
    setAdditionalServices((prev) => [...prev, candidate]);
    setAddServiceFeedback(null);
  };

  const handleRemoveAdditionalService = (serviceIdToRemove: string) => {
    setAdditionalServices((prev) => prev.filter((s) => s.id !== serviceIdToRemove));
    setAddServiceFeedback(null);
    setError(null);
  };

  const validateAndCreateNewCustomer = async (): Promise<any | null> => {
    const trimmedName = newCustomerName.trim();
    const trimmedPhone = newCustomerPhone.trim();

    if (!trimmedName && !trimmedPhone) {
      setMissingField('customer_both');
      setError('Falta preencher o nome e o contato (WhatsApp com DDD) da cliente.');
      newCustomerNameInputRef.current?.focus();
      return null;
    }

    if (!trimmedName) {
      setMissingField('customer_name');
      setError('Falta preencher o nome da cliente.');
      newCustomerNameInputRef.current?.focus();
      return null;
    }

    if (!trimmedPhone) {
      setMissingField('customer_phone');
      setError('Falta preencher o contato (WhatsApp com DDD) da cliente.');
      newCustomerPhoneInputRef.current?.focus();
      return null;
    }

    const phoneValidation = validateBrPhone(trimmedPhone);
    if (!phoneValidation.valid) {
      setMissingField('customer_phone');
      setError(
        `Contato da cliente inválido: ${phoneValidation.error || 'informe o WhatsApp com DDD. Ex: (27) 99999-9999'}`
      );
      newCustomerPhoneInputRef.current?.focus();
      return null;
    }

    setCreatingCustomer(true);
    setMissingField(null);
    setError(null);
    try {
      const { data, error: insertError } = await supabase
        .from('customers')
        .insert({
          tenant_id: tenantId,
          name: trimmedName,
          phone: phoneValidation.digits,
        } as any)
        .select('*')
        .single();

      if (insertError) throw insertError;

      setSelectedCustomer(data);
      setIsCreatingCustomer(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      return data;
    } catch (err: any) {
      setError(err.message || 'Erro ao criar cliente');
      return null;
    } finally {
      setCreatingCustomer(false);
    }
  };

  const handleCreateCustomer = async () => {
    await validateAndCreateNewCustomer();
  };

  const handleSubmit = async () => {
    if (!selectedService) {
      setStep(1);
      setError('Falta selecionar o serviço do agendamento.');
      return;
    }

    if (!selectedTime) {
      setStep(3);
      setError('Falta selecionar o horário do agendamento.');
      return;
    }

    let customerToUse = selectedCustomer;
    if (!customerToUse) {
      if (isCreatingCustomer) {
        const createdCustomer = await validateAndCreateNewCustomer();
        if (!createdCustomer) return;
        customerToUse = createdCustomer;
      } else {
        setMissingField('customer_search');
        if (customerSearch.trim().length > 0) {
          setError(
            'Falta selecionar a cliente: toque no nome dela na lista abaixo ou clique em "+ Novo cliente" para cadastrar o contato.'
          );
        } else {
          setError('Falta informar a cliente: busque pelo nome/telefone ou clique em "+ Novo cliente".');
        }
        customerSearchInputRef.current?.focus();
        return;
      }
    }

    if (!isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) {
      setError('A data selecionada está fora da antecedência máxima configurada.');
      return;
    }
    if (currentMultiServiceValidation && !currentMultiServiceValidation.valid) {
      setError(
        currentMultiServiceValidation.message ||
        'Essa combinação de serviços não cabe no horário selecionado. Escolha outro horário ou remova um serviço.'
      );
      return;
    }

    setMissingField(null);
    setError(null);
    try {
      const [h, m] = selectedTime.split(':').map(Number);
      const scheduledAt = new Date(selectedDate);
      scheduledAt.setHours(h, m, 0, 0);

      let resolvedPro = selectedPro;
      if (!resolvedPro) {
        if (currentMultiServiceValidation?.eligibleProIds?.length) {
          const pickedId = currentMultiServiceValidation.eligibleProIds[0];
          resolvedPro = activeProfessionals.find((p) => p.id === pickedId) ?? null;
        } else {
          const chosenSlot = rawSlots.find((s) => s.time === selectedTime && s.available);
          if (chosenSlot?.availableProIds?.length) {
            const pickedId = chosenSlot.availableProIds[0];
            resolvedPro = activeProfessionals.find((p) => p.id === pickedId) ?? null;
          } else if (activeProfessionals.length > 0) {
            resolvedPro = activeProfessionals[0];
          }
        }
      }

      const safeProColor = sanitizeHexColor(resolvedPro?.agenda_color, theme.accent);

      await onCreate({
        customer_id: customerToUse.id,
        professional_id: resolvedPro?.id ?? null,
        service_id: selectedService.id,
        scheduled_at: scheduledAt.toISOString(),
        payment_mode: 'local',
        payment_method: paymentMethod,
        confirmation_status: confirmationStatus,
        booking_source: 'manual',
        amount_total: totalPrice,
        duration_minutes: totalDurationMinutes,
        buffer_minutes: finalBufferMinutes,
        pro_color: safeProColor,
        notes: notes.trim() || undefined,
        selected_services: selectedServicesList.map((svc, idx) => ({
          service_id: svc.id,
          service_name: svc.name,
          price: Number(svc.price || 0),
          home_price_extra: 0,
          duration_minutes: Number(svc.duration_minutes) || 30,
          buffer_minutes: Number(svc.buffer_minutes || 0),
          sort_order: idx,
          is_primary: idx === 0,
        })),
      });
    } catch (err: any) {
      console.error('Erro ao criar agendamento:', err);
      const msg = err?.message || err?.error_description || 'Erro ao criar agendamento. Tente novamente.';
      setError(msg);
    }
  };

  const STEPS = ['Serviço', 'Profissional', 'Horário', 'Confirmar'];

  return createPortal(
    <div
      className="fixed inset-x-0 top-16 bottom-0 md:inset-0 z-[100] flex items-end md:items-center justify-center pt-6 md:p-4 backdrop-blur-md overscroll-none"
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
          className="px-6 py-4 sm:p-6 sm:pb-5 shrink-0 border-b"
          style={{ borderColor: 'var(--glass-border-subtle, var(--theme-border))' }}
        >
          <div className="flex justify-between items-start mb-3 sm:mb-5">
            <div>
              <h2 className="font-serif text-xl sm:text-2xl font-bold" style={{ color: 'var(--theme-text-primary)' }}>
                Novo agendamento
              </h2>
              <p className="text-xs mt-0.5 sm:mt-1 font-medium opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                Passo {step} de {STEPS.length} — {STEPS[step - 1]}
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
          {/* Step indicator */}
          <div className="flex items-center gap-2">
            {STEPS.map((_, i) => (
              <div
                key={i}
                className="h-1 flex-1 rounded-full transition-all duration-300"
                style={{ background: i < step ? 'var(--theme-accent-gradient)' : 'var(--theme-border)' }}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto overscroll-contain flex-1 p-6">
          {/* Step 1: Service */}
          {step === 1 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider mb-1 opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                Escolha o serviço
              </p>
              {activeCatalogServices.map((svc) => {
                const isSelected = selectedService?.id === svc.id;
                const svcHex = sanitizeHexColor(svc.color, theme.accent);
                return (
                  <div
                    key={svc.id}
                    onClick={() => {
                      setSelectedService(svc);
                      setAdditionalServices((prev) => prev.filter((item) => item.id !== svc.id));
                      setSelectedTime(null);
                    }}
                    className="flex items-center gap-4 p-4 rounded-2xl border cursor-pointer transition-colors"
                    style={{
                      borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                      background: isSelected ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                    }}
                  >
                    {svc.photo_url ? (
                      <img src={svc.photo_url} alt={svc.name} className="w-11 h-11 rounded-xl object-cover shrink-0" />
                    ) : (
                      <div
                        className="w-11 h-11 rounded-xl shrink-0 flex items-center justify-center"
                        style={{ background: `${svcHex}20` }}
                      >
                        <div className="w-3 h-3 rounded-full" style={{ background: svcHex }} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm" style={{ color: 'var(--theme-text-primary)' }}>
                        {svc.name}
                      </p>
                      <p className="text-xs mt-0.5 opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                        {svc.duration_minutes} min {svc.buffer_minutes > 0 && `+ ${svc.buffer_minutes} min buffer`}
                      </p>
                    </div>
                    <p className="font-bold text-sm shrink-0" style={{ color: 'var(--theme-accent)' }}>
                      {fmt.format(svc.price)}
                    </p>
                    <div
                      className="w-5 h-5 rounded-full border flex items-center justify-center transition-colors shrink-0"
                      style={{
                        borderColor: isSelected ? 'transparent' : 'var(--theme-border)',
                        background: isSelected ? 'var(--theme-accent-gradient)' : 'transparent',
                      }}
                    >
                      {isSelected && <Check className="w-3 h-3 text-white" />}
                    </div>
                  </div>
                );
              })}
              {activeCatalogServices.length === 0 && (
                <p className="text-center py-10 text-sm" style={{ color: 'var(--theme-text-secondary)' }}>
                  Nenhum serviço ativo. Cadastre serviços primeiro.
                </p>
              )}
            </div>
          )}

          {/* Step 2: Professional */}
          {step === 2 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider mb-1 opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                Escolha o profissional
              </p>
              {/* Any */}
              <div
                onClick={() => {
                  setSelectedPro(null);
                  setSelectedTime(null);
                }}
                className="flex items-center gap-4 p-4 rounded-2xl border cursor-pointer transition-colors"
                style={{
                  borderColor: selectedPro === null ? 'var(--theme-accent)' : 'var(--theme-border)',
                  background: selectedPro === null ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                }}
              >
                <div
                  className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                  style={{ background: 'var(--theme-border)', color: 'var(--theme-text-secondary)' }}
                >
                  ?
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-sm" style={{ color: 'var(--theme-text-primary)' }}>
                    Qualquer profissional
                  </p>
                  <p className="text-xs mt-0.5 opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                    Primeiro horário disponível
                  </p>
                </div>
                {selectedPro === null && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--theme-accent)' }} />}
              </div>
              {activeProfessionals.map((pro) => {
                const isSelected = selectedPro?.id === pro.id;
                const proHex = sanitizeHexColor(pro.agenda_color, theme.accent);
                return (
                  <div
                    key={pro.id}
                    onClick={() => {
                      setSelectedPro(pro);
                      setSelectedTime(null);
                    }}
                    className="flex items-center gap-4 p-4 rounded-2xl border cursor-pointer transition-colors"
                    style={{
                      borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                      background: isSelected ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                    }}
                  >
                    <div
                      className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center font-bold text-sm shrink-0"
                      style={{ background: `${proHex}20`, color: proHex }}
                    >
                      {pro.photo_url ? (
                        <img src={pro.photo_url} alt={pro.name} className="w-full h-full object-cover" />
                      ) : (
                        pro.name.substring(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="font-semibold text-sm" style={{ color: 'var(--theme-text-primary)' }}>
                        {pro.name}
                      </p>
                      <p className="text-xs mt-0.5 opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                        {pro.role_title}
                      </p>
                    </div>
                    {isSelected && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--theme-accent)' }} />}
                  </div>
                );
              })}
            </div>
          )}

          {/* Step 3: Date + Time */}
          {step === 3 && (
            <div className="space-y-6">
              {/* Day picker */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <p className="text-xs font-bold uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Escolha a data
                  </p>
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
                          if (!isDateWithinBookingHorizon(picked, maxAdvanceDays)) return;
                          const pickedHours = resolveEffectiveBusinessHoursForDate(
                            picked,
                            businessHours,
                            availabilityMeta?.specialBusinessHours ?? []
                          );
                          if (pickedHours && !pickedHours.is_open) {
                            setError('O estabelecimento está fechado na data selecionada.');
                            return;
                          }
                          setError(null);
                          setSelectedDate(picked);
                          setSelectedTime(null);
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                    </label>
                  )}
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {availableDays.map((day) => {
                    const dayHours = resolveEffectiveBusinessHoursForDate(
                      day,
                      businessHours,
                      availabilityMeta?.specialBusinessHours ?? []
                    );
                    const isOpen = dayHours?.is_open;
                    const isSelected = format(day, 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd');
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => {
                          if (isOpen) {
                            setSelectedDate(day);
                            setSelectedTime(null);
                          }
                        }}
                        disabled={!isOpen}
                        className="flex flex-col items-center gap-0.5 px-3 py-3 rounded-2xl border text-xs font-bold shrink-0 min-w-[54px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                        style={{
                          borderColor: isSelected ? 'var(--theme-accent)' : 'var(--theme-border)',
                          background: isSelected
                            ? 'var(--theme-accent-gradient)'
                            : isOpen
                              ? 'var(--theme-bg-hover)'
                              : 'transparent',
                          color: isSelected
                            ? 'var(--theme-btn-primary-text)'
                            : isOpen
                              ? 'var(--theme-text-primary)'
                              : 'var(--theme-text-secondary)',
                          opacity: isOpen ? 1 : 0.4,
                        }}
                      >
                        <span className="text-[10px] opacity-70 font-semibold">{format(day, 'EEE', { locale: ptBR })}</span>
                        <span className="text-base leading-tight">{format(day, 'd')}</span>
                        <span className="text-[9px] uppercase opacity-70">{format(day, 'MMM', { locale: ptBR })}</span>
                        {!isOpen && <span className="text-[8px] opacity-70">Fechado</span>}
                      </button>
                    );
                  })}
                  {horizonData.hasMore && (
                    <button
                      type="button"
                      onClick={() => setVisibleDaysLimit((prev) => prev + CAROUSEL_LOAD_MORE_STEP)}
                      className="flex flex-col items-center justify-center gap-1 px-3.5 py-3 rounded-2xl border text-xs font-bold shrink-0 transition-colors cursor-pointer"
                      style={{
                        borderColor: 'var(--theme-border)',
                        background: 'var(--theme-bg-hover)',
                        color: 'var(--theme-accent)',
                      }}
                    >
                      <Plus className="w-4 h-4" />
                      <span className="text-[9px] uppercase whitespace-nowrap">Mais datas</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Time slots */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <p className="text-xs font-bold uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Escolha o horário em {format(selectedDate, "dd 'de' MMMM", { locale: ptBR })}
                  </p>
                  {additionalServices.length > 0 && (
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      <span className="truncate max-w-[180px]" style={{ color: 'var(--theme-text-secondary)' }}>
                        {allServicesLabel} ({formatDurationCompact(totalDurationMinutes)})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAdditionalServices([]);
                          setSelectedTime(null);
                        }}
                        className="underline font-bold cursor-pointer shrink-0"
                        style={{ color: 'var(--theme-accent)' }}
                      >
                        Remover extras
                      </button>
                    </div>
                  )}
                </div>

                {availableSlots.length === 0 ? (
                  <div
                    className="text-center py-10 px-4 rounded-2xl"
                    style={{ background: 'var(--theme-bg-hover)', color: 'var(--theme-text-secondary)' }}
                  >
                    <Clock className="w-7 h-7 mx-auto mb-3 opacity-30" />
                    <p className="text-sm font-semibold mb-1">Nenhum horário disponível.</p>
                    <p className="text-xs opacity-70">
                      Os horários desta data já passaram, estão bloqueados ou não comportam a duração total selecionada.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2.5">
                    {availableSlots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setSelectedTime(slot)}
                        className="py-3 rounded-xl text-sm font-bold border transition-colors cursor-pointer"
                        style={{
                          borderColor: selectedTime === slot ? 'transparent' : 'var(--theme-border)',
                          background: selectedTime === slot ? 'var(--theme-accent-gradient)' : 'var(--theme-bg-hover)',
                          color: selectedTime === slot ? 'var(--theme-btn-primary-text)' : 'var(--theme-text-primary)',
                        }}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 4: Confirm */}
          {step === 4 && (
            <div className="space-y-6">
              {/* Customer search / create */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-xs font-bold uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Cliente *
                  </label>
                  {!selectedCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingCustomer(!isCreatingCustomer);
                        setMissingField(null);
                        setError(null);
                      }}
                      className="text-xs font-bold cursor-pointer"
                      style={{ color: 'var(--theme-accent)' }}
                    >
                      {isCreatingCustomer ? 'Buscar existente' : '+ Novo cliente'}
                    </button>
                  )}
                </div>

                {selectedCustomer ? (
                  <div
                    className="flex items-center gap-3 p-4 rounded-2xl border"
                    style={{ borderColor: 'var(--theme-accent)', background: 'var(--theme-calendar-available-bg)' }}
                  >
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0"
                      style={{ background: 'var(--theme-calendar-available-bg)', color: 'var(--theme-accent)' }}
                    >
                      {selectedCustomer.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm" style={{ color: 'var(--theme-text-primary)' }}>
                        {selectedCustomer.name}
                      </p>
                      <p className="text-xs mt-0.5 opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                        {formatBrPhoneMask(selectedCustomer.phone)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(null);
                        setMissingField(null);
                        setError(null);
                      }}
                      className="text-xs font-bold shrink-0 cursor-pointer"
                      style={{ color: 'var(--theme-text-secondary)' }}
                    >
                      Trocar
                    </button>
                  </div>
                ) : isCreatingCustomer ? (
                  <div
                    className="space-y-3 p-4 rounded-2xl border"
                    style={{ borderColor: 'var(--theme-border)', background: 'var(--theme-bg-hover)' }}
                  >
                    <div>
                      <label
                        className="block text-[11px] font-bold uppercase tracking-wider mb-1.5"
                        style={{
                          color:
                            missingField === 'customer_name' || missingField === 'customer_both'
                              ? '#EF4444'
                              : 'var(--theme-text-secondary)',
                        }}
                      >
                        Nome da cliente *
                      </label>
                      <input
                        ref={newCustomerNameInputRef}
                        value={newCustomerName}
                        onChange={(e) => {
                          setNewCustomerName(e.target.value);
                          if (missingField === 'customer_name') {
                            setMissingField(null);
                            setError(null);
                          } else if (missingField === 'customer_both') {
                            setMissingField('customer_phone');
                          }
                        }}
                        className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none transition-colors"
                        style={{
                          background: 'var(--theme-input-bg)',
                          color: 'var(--theme-input-text)',
                          border:
                            missingField === 'customer_name' || missingField === 'customer_both'
                              ? '1.5px solid #EF4444'
                              : '1px solid var(--theme-input-border)',
                        }}
                        placeholder="Nome completo..."
                      />
                      {(missingField === 'customer_name' || missingField === 'customer_both') && (
                        <p className="text-[11px] mt-1 font-semibold text-red-500">
                          Falta informar o nome da cliente
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-bold uppercase tracking-wider mb-1.5"
                        style={{
                          color:
                            missingField === 'customer_phone' || missingField === 'customer_both'
                              ? '#EF4444'
                              : 'var(--theme-text-secondary)',
                        }}
                      >
                        Contato / WhatsApp com DDD *
                      </label>
                      <input
                        ref={newCustomerPhoneInputRef}
                        type="tel"
                        value={newCustomerPhone}
                        onChange={(e) => {
                          setNewCustomerPhone(formatBrPhoneMask(e.target.value));
                          if (missingField === 'customer_phone') {
                            setMissingField(null);
                            setError(null);
                          } else if (missingField === 'customer_both') {
                            setMissingField('customer_name');
                          }
                        }}
                        className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none transition-colors"
                        style={{
                          background: 'var(--theme-input-bg)',
                          color: 'var(--theme-input-text)',
                          border:
                            missingField === 'customer_phone' || missingField === 'customer_both'
                              ? '1.5px solid #EF4444'
                              : '1px solid var(--theme-input-border)',
                        }}
                        placeholder="(27) 99999-9999"
                      />
                      {missingField === 'customer_phone' || missingField === 'customer_both' ? (
                        <p className="text-[11px] mt-1 font-semibold text-red-500">
                          Falta informar o contato (WhatsApp com DDD) da cliente
                        </p>
                      ) : (
                        <p className="text-[11px] mt-1 opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                          Ex: (27) 99999-9999 — informe com DDD
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleCreateCustomer}
                      disabled={creatingCustomer}
                      className="w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      style={{ background: 'var(--theme-accent-gradient)', color: 'var(--theme-btn-primary-text)' }}
                    >
                      {creatingCustomer ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Cadastrar e selecionar'}
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute left-3.5 top-3.5 w-4 h-4" style={{ color: 'var(--theme-text-secondary)' }} />
                    <input
                      ref={customerSearchInputRef}
                      value={customerSearch}
                      onChange={(e) => {
                        setCustomerSearch(e.target.value);
                        if (missingField === 'customer_search') {
                          setMissingField(null);
                          setError(null);
                        }
                      }}
                      className="w-full rounded-xl pl-11 pr-4 py-3 text-sm focus:outline-none border transition-colors"
                      style={{
                        background: 'var(--theme-input-bg)',
                        borderColor:
                          missingField === 'customer_search' ? '#EF4444' : 'var(--theme-input-border)',
                        borderWidth: missingField === 'customer_search' ? '1.5px' : '1px',
                        color: 'var(--theme-input-text)',
                      }}
                      placeholder="Buscar por nome ou telefone..."
                    />
                    {missingField === 'customer_search' && (
                      <p className="text-[11px] mt-1 font-semibold text-red-500">
                        Selecione uma cliente na lista ou toque em &quot;+ Novo cliente&quot; acima
                      </p>
                    )}
                    {customerResults.length > 0 && (
                      <div
                        className="absolute top-full left-0 right-0 mt-2 border rounded-2xl shadow-lg overflow-hidden z-10"
                        style={{ background: 'var(--theme-card-bg)', borderColor: 'var(--theme-border)' }}
                      >
                        {customerResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCustomer(c);
                              setCustomerSearch('');
                              setCustomerResults([]);
                              setMissingField(null);
                              setError(null);
                            }}
                            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-black/5 transition-colors text-left cursor-pointer"
                          >
                            <div
                              className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                              style={{ background: 'var(--theme-calendar-available-bg)', color: 'var(--theme-accent)' }}
                            >
                              {c.name.substring(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold" style={{ color: 'var(--theme-text-primary)' }}>
                                {c.name}
                              </p>
                              <p className="text-xs opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                                {formatBrPhoneMask(c.phone)}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchingCustomers && (
                      <Loader2 className="absolute right-3.5 top-3.5 w-4 h-4 animate-spin" style={{ color: 'var(--theme-text-secondary)' }} />
                    )}
                  </div>
                )}
              </div>

              {/* Payment Method & Confirmation Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-2 uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Forma de pagamento
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'local', label: 'No local' },
                      { id: 'pix', label: 'PIX' },
                      { id: 'card', label: 'Cartão' },
                    ] as const).map((opt) => {
                      const active = paymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPaymentMethod(opt.id)}
                          className="py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--theme-accent)' : 'var(--theme-border)',
                            background: active ? 'var(--theme-accent-gradient)' : 'var(--theme-bg-hover)',
                            color: active ? 'var(--theme-btn-primary-text)' : 'var(--theme-text-secondary)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-2 uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Status de confirmação
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'confirmed', label: 'Confirmado' },
                      { id: 'pending', label: 'Aguardando' },
                    ] as const).map((opt) => {
                      const active = confirmationStatus === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setConfirmationStatus(opt.id)}
                          className="py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--theme-accent)' : 'var(--theme-border)',
                            background: active ? 'var(--theme-accent-gradient)' : 'var(--theme-bg-hover)',
                            color: active ? 'var(--theme-btn-primary-text)' : 'var(--theme-text-secondary)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Summary + Minimalist Multi-Service Inclusion */}
              <div
                className="rounded-2xl border p-5 space-y-3.5"
                style={{ borderColor: 'var(--theme-border)', background: 'var(--theme-bg-hover)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                    Resumo
                  </p>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs font-bold hover:opacity-80 cursor-pointer"
                    style={{ color: 'var(--theme-accent)' }}
                  >
                    Alterar horário
                  </button>
                </div>

                {/* Lista limpa dos serviços selecionados com miniatura */}
                <div className="divide-y" style={{ borderColor: 'var(--theme-border)' }}>
                  {(sequentialSchedule?.items ||
                    selectedServicesList.map((svc) => ({
                      service: svc,
                      startTime: selectedTime || '',
                      endTime: '',
                      durationMinutes: Number(svc?.duration_minutes) || 30,
                    }))).map((item, idx) => {
                      const svcObj = item.service as Service;
                      const svcHex = sanitizeHexColor(svcObj?.color, theme.accent);
                      return (
                        <div
                          key={`${svcObj?.id || idx}-${idx}`}
                          className="py-2.5 first:pt-1 flex items-center justify-between gap-3"
                          style={{ borderColor: 'var(--theme-border)' }}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className="w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                              style={{ background: `${svcHex}18` }}
                            >
                              {svcObj?.photo_url ? (
                                <img
                                  src={svcObj.photo_url}
                                  alt={svcObj.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Scissors className="w-4 h-4" style={{ color: svcHex }} />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold truncate" style={{ color: 'var(--theme-text-primary)' }}>
                                {svcObj?.name}
                              </p>
                              <p className="text-xs opacity-75" style={{ color: 'var(--theme-text-secondary)' }}>
                                {selectedServicesList.length > 1 && item.startTime && item.endTime
                                  ? `${item.startTime} às ${item.endTime} · ${formatDurationCompact(item.durationMinutes)}`
                                  : formatDurationCompact(item.durationMinutes)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-bold" style={{ color: 'var(--theme-text-primary)' }}>
                              {fmt.format(Number(svcObj?.price || 0))}
                            </span>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveAdditionalService(svcObj.id)}
                                aria-label={`Remover ${svcObj?.name}`}
                                title="Remover serviço"
                                className="w-7 h-7 rounded-full flex items-center justify-center transition-opacity hover:opacity-80 cursor-pointer"
                                style={{
                                  background: 'var(--theme-card-bg)',
                                  border: '1px solid var(--theme-border)',
                                  color: 'var(--theme-text-secondary)',
                                }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Botão minimalista estilo Apple com toque suave da cor de destaque */}
                {totalExtraCatalogCount > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAddServiceFeedback(null);
                        setShowAddServicePicker(true);
                      }}
                      className="group w-full rounded-2xl px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-opacity hover:opacity-90 active:opacity-75 cursor-pointer"
                      style={{
                        background: `color-mix(in srgb, ${theme.accent} 10%, transparent)`,
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                          style={{
                            background: `color-mix(in srgb, ${theme.accent} 16%, transparent)`,
                            color: theme.accent,
                          }}
                        >
                          <PlusCircle className="w-4.5 h-4.5 stroke-[1.75]" />
                        </div>
                        <span className="text-sm font-semibold truncate" style={{ color: theme.accent }}>
                          {additionalServices.length > 0 ? 'Incluir mais um serviço' : 'Incluir outro serviço'}
                        </span>
                      </div>

                      <ChevronRight
                        className="w-4 h-4 shrink-0 opacity-65 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                        style={{ color: theme.accent }}
                      />
                    </button>
                  </div>
                )}

                {/* Metadados da Reserva */}
                <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--theme-border)' }}>
                  {[
                    { label: 'Profissional', value: selectedPro?.name ?? 'Qualquer disponível' },
                    { label: 'Data', value: format(selectedDate, "dd 'de' MMMM", { locale: ptBR }) },
                    {
                      label: 'Horário',
                      value:
                        sequentialSchedule && selectedServicesList.length > 1
                          ? `${sequentialSchedule.startTime} às ${sequentialSchedule.endTime}`
                          : selectedTime,
                    },
                    { label: 'Duração total', value: formatDurationCompact(totalDurationMinutes) },
                    {
                      label: 'Pagamento',
                      value: paymentMethod === 'pix' ? 'PIX' : paymentMethod === 'card' ? 'Cartão' : 'No local',
                    },
                    { label: 'Valor total', value: fmt.format(totalPrice) },
                  ].map(
                    (row) =>
                      row.value && (
                        <div key={row.label} className="flex items-center justify-between text-sm">
                          <span style={{ color: 'var(--theme-text-secondary)' }}>{row.label}</span>
                          <span className="font-semibold" style={{ color: 'var(--theme-text-primary)' }}>
                            {row.value}
                          </span>
                        </div>
                      )
                  )}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold mb-2.5 uppercase tracking-wider opacity-70" style={{ color: 'var(--theme-text-secondary)' }}>
                  Observações
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="w-full border rounded-xl px-4 py-3 text-sm focus:outline-none resize-none"
                  style={{
                    background: 'var(--theme-input-bg)',
                    borderColor: 'var(--theme-input-border)',
                    color: 'var(--theme-input-text)',
                  }}
                  placeholder="Preferências, alergias, detalhes..."
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex flex-col gap-3 p-6 pt-4 shrink-0 border-t"
          style={{
            borderColor: 'var(--glass-border-subtle, var(--theme-border))',
            background: 'var(--glass-surface-subtle, transparent)',
          }}
        >
          {error && (
            <div
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold text-center"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.08)',
                borderColor: 'rgba(239, 68, 68, 0.3)',
                color: '#EF4444',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex gap-3 w-full">
            <button
              type="button"
              onClick={() => (step > 1 ? setStep((s) => (s - 1) as any) : onClose())}
              className="flex-1 py-3.5 rounded-xl border font-semibold text-sm transition-opacity hover:opacity-80 cursor-pointer"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text-secondary)' }}
            >
              {step === 1 ? 'Cancelar' : 'Voltar'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (step < 4) setStep((s) => (s + 1) as any);
                else handleSubmit();
              }}
              disabled={(step === 1 && !selectedService) || (step === 3 && !selectedTime) || isLoading}
              className="flex-1 py-3.5 rounded-xl font-bold text-sm transition-opacity disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
              style={{ background: 'var(--theme-accent-gradient)', color: 'var(--theme-btn-primary-text)' }}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Criando...
                </>
              ) : step < 4 ? (
                'Continuar'
              ) : (
                <>
                  <Check className="w-4 h-4" /> Confirmar
                </>
              )}
            </button>
          </div>
        </div>

        {/* Popup / Sheet Interno: Incluir Outro Serviço (com miniatura dos serviços) */}
        {showAddServicePicker && step === 4 && (
          <div
            className="absolute inset-0 z-30 flex flex-col overflow-hidden"
            style={{
              background: 'var(--glass-surface-strong, var(--theme-card-bg))',
              backdropFilter: 'saturate(200%) blur(32px)',
              WebkitBackdropFilter: 'saturate(200%) blur(32px)',
            }}
          >
            {/* Header do Popup */}
            <div
              className="px-6 py-4 sm:p-6 sm:pb-4 border-b flex items-start justify-between gap-3 shrink-0"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <div>
                <h3 className="font-serif text-lg sm:text-xl font-bold" style={{ color: 'var(--theme-text-primary)' }}>
                  Incluir outro serviço
                </h3>
                <p className="text-xs mt-1 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
                  Realizado logo em seguida com{' '}
                  <strong style={{ color: 'var(--theme-text-primary)' }}>
                    {selectedPro?.name ?? 'o mesmo profissional'}
                  </strong>
                  , no mesmo agendamento.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddServicePicker(false);
                  setAddServiceFeedback(null);
                }}
                aria-label="Fechar"
                className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                style={{ color: 'var(--theme-text-secondary)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Busca opcional quando há mais de 6 serviços extras */}
            {totalExtraCatalogCount > 6 && (
              <div className="px-6 pt-3.5 shrink-0">
                <div className="relative">
                  <Search
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--theme-text-secondary)' }}
                  />
                  <input
                    type="text"
                    value={addServiceSearch}
                    onChange={(e) => setAddServiceSearch(e.target.value)}
                    placeholder="Buscar serviço..."
                    className="w-full h-10 rounded-xl border pl-10 pr-3 text-xs sm:text-sm focus:outline-none"
                    style={{
                      background: 'var(--theme-input-bg)',
                      borderColor: 'var(--theme-input-border)',
                      color: 'var(--theme-input-text)',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Alerta amigável se não couber no horário */}
            {addServiceFeedback && (
              <div className="px-6 pt-3 shrink-0">
                <div
                  className="rounded-2xl border p-3 text-xs font-medium space-y-1.5"
                  style={{
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                    background: 'rgba(239, 68, 68, 0.08)',
                    color: '#EF4444',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{addServiceFeedback}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddServicePicker(false);
                      setAddServiceFeedback(null);
                      setStep(3);
                    }}
                    className="text-[11px] font-bold underline cursor-pointer"
                    style={{ color: '#EF4444' }}
                  >
                    Escolher outro horário
                  </button>
                </div>
              </div>
            )}

            {/* Lista de serviços com miniatura */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-4 space-y-2.5">
              {candidateAdditionalServices.length === 0 ? (
                <p className="text-xs py-8 text-center" style={{ color: 'var(--theme-text-secondary)' }}>
                  Nenhum serviço encontrado.
                </p>
              ) : (
                candidateAdditionalServices.map(({ service: cand, isAdded, validation }) => {
                  const fits = validation.valid;
                  const candHex = sanitizeHexColor(cand.color, theme.accent);
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => {
                        if (isAdded) {
                          handleRemoveAdditionalService(cand.id);
                        } else {
                          handleTryAddAdditionalService(cand, validation);
                        }
                      }}
                      className="w-full rounded-2xl border p-3 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                      style={{
                        borderColor: isAdded ? 'var(--theme-accent)' : 'var(--theme-border)',
                        background: isAdded ? 'var(--theme-calendar-available-bg)' : 'var(--theme-bg-hover)',
                        opacity: isAdded || fits ? 1 : 0.58,
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className="w-12 h-12 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                          style={{ background: `${candHex}18` }}
                        >
                          {cand.photo_url ? (
                            <img
                              src={cand.photo_url}
                              alt={cand.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Scissors className="w-4.5 h-4.5" style={{ color: candHex }} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate" style={{ color: 'var(--theme-text-primary)' }}>
                            {cand.name}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--theme-text-secondary)' }}>
                            {formatDurationCompact(cand.duration_minutes)} ·{' '}
                            <strong style={{ color: 'var(--theme-text-primary)' }}>{fmt.format(cand.price)}</strong>
                          </p>
                          {!isAdded && !fits && (
                            <p className="text-[11px] mt-0.5 opacity-80" style={{ color: 'var(--theme-text-secondary)' }}>
                              Não cabe neste horário
                            </p>
                          )}
                        </div>
                      </div>

                      <span
                        className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 inline-flex items-center gap-1"
                        style={{
                          background: isAdded
                            ? 'var(--theme-accent-gradient)'
                            : fits
                              ? `color-mix(in srgb, ${theme.accent} 14%, transparent)`
                              : 'var(--theme-card-bg)',
                          color: isAdded
                            ? 'var(--theme-btn-primary-text)'
                            : fits
                              ? theme.accent
                              : 'var(--theme-text-secondary)',
                        }}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Incluído</span>
                          </>
                        ) : fits ? (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Incluir</span>
                          </>
                        ) : (
                          <span>Indisponível</span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Rodapé do Popup com Resumo Vivo + Botão Concluir */}
            <div
              className="px-6 py-4 border-t flex items-center justify-between gap-4 shrink-0"
              style={{
                borderColor: 'var(--glass-border-subtle, var(--theme-border))',
                background: 'var(--glass-surface-subtle, var(--theme-card-bg))',
              }}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium truncate" style={{ color: 'var(--theme-text-secondary)' }}>
                  {selectedServicesList.length}{' '}
                  {selectedServicesList.length === 1 ? 'serviço' : 'serviços'} ·{' '}
                  {formatDurationCompact(totalDurationMinutes)}
                </p>
                <p className="text-sm sm:text-base font-extrabold leading-tight mt-0.5" style={{ color: 'var(--theme-text-primary)' }}>
                  {fmt.format(totalPrice)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowAddServicePicker(false);
                  setAddServiceFeedback(null);
                }}
                className="px-6 py-3 rounded-xl text-xs sm:text-sm font-bold transition-opacity hover:opacity-90 cursor-pointer shrink-0"
                style={{
                  background: 'var(--theme-accent-gradient)',
                  color: 'var(--theme-btn-primary-text)',
                }}
              >
                Concluir
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
