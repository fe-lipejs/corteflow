import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useParams } from "react-router-dom";
import { useTenantSlug } from "../../hooks/useTenantSlug";
import { useLockBodyScroll } from "../../hooks/useLockBodyScroll";
import { useIOSStatusBarColor } from "../../components/ui/IOSStatusBarShield";
import { getTenantPortalUrl, getTenantPublicUrl, getTenantSuccessUrl } from "../../lib/tenantUrl";
import { AnimatePresence, motion } from "framer-motion";
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Navigation,
  Scissors,
  Star,
  User,
  X,
  Zap,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Store,
  Home,
  Plus,
  PlusCircle,
  Search,
} from "lucide-react";
import { format, addDays, startOfDay, endOfDay, differenceInCalendarDays } from "date-fns";
import { ptBR } from "date-fns/locale/pt-BR";
import {
  generateAvailableSlots,
  resolveEffectiveBusinessHoursForDate,
  buildSequentialServiceSchedule,
  validateMultiServiceSequenceAtTime,
} from "../../lib/availability";
import type { Slot } from "../../lib/availability";
import {
  buildHorizonDateList,
  CAROUSEL_LOAD_MORE_STEP,
  INITIAL_CAROUSEL_DAYS_CAP,
  isDateWithinBookingHorizon,
  resolveMaxAdvanceDays,
} from "../../lib/bookingHorizon";
import { supabase } from "../../integrations/supabase/client";
import { usePhoneFormat } from "../../hooks/usePhoneFormat";
import { useTheme, getThemeById, adjustColorBrightness, normalizeAccentColor } from "../../contexts/ThemeContext";
import { usePublicStore, PUBLIC_STORE_QUERY_KEY } from "../../hooks/usePublicStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getThemeContrastEngine } from "../../lib/themeEngine";
import { HomeLocationWizard, type LocationWizardResult } from "../../components/public/HomeLocationWizard";
import { trackEvent, ActiveDwellTracker } from "../../lib/analytics";
import { useTenantPortalTheme } from "../../hooks/useTenantPortalTheme";
import { PortalLoadingScreen } from "../../components/public/PortalLoadingScreen";
import { StripeLivePaymentSection, type StripeLivePaymentHandle } from "../../components/public/StripeLivePaymentSection";

// ── Icons ────────────────────────────────────────────────────────────────────
const InstagramIcon = ({ className, style }: { className?: string; style?: React.CSSProperties }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
  >
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
  </svg>
);

const WhatsAppIcon = ({ className, style }: { className?: string; style?: React.CSSProperties }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    style={style}
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
    <path d="M12 0C5.373 0 0 5.373 0 12c0 2.117.553 4.103 1.52 5.83L.058 23.277a.5.5 0 0 0 .608.636l5.707-1.512A11.946 11.946 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 0 1-5.007-1.376l-.357-.213-3.706.982.995-3.613-.234-.374A9.818 9.818 0 0 1 2.182 12C2.182 6.574 6.574 2.182 12 2.182c5.426 0 9.818 4.392 9.818 9.818 0 5.426-4.392 9.818-9.818 9.818z" />
  </svg>
);

// ── Types ─────────────────────────────────────────────────────────────────────
type PaymentScope = "full" | "partial" | "local";
type PaymentMethod = "pix" | "card" | "cash";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAYS_FULL = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

const money = (val: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val || 0);

const onlyDigits = (str: string) => (str || "").replace(/\D/g, "");

function haversineKm(pos1: { lat: number; lng: number }, pos2: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((pos2.lat - pos1.lat) * Math.PI) / 180;
  const dLon = ((pos2.lng - pos1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 * Math.cos((pos1.lat * Math.PI) / 180) * Math.cos((pos2.lat * Math.PI) / 180);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// ── SlotGrid Component ────────────────────────────────────────────────────────
function SlotGrid({
  allSlots,
  selectedTime,
  onSelect,
  accent,
  theme,
  isDark,
}: {
  allSlots: Slot[];
  selectedTime: string;
  onSelect: (t: string) => void;
  accent: string;
  theme: any;
  isDark: boolean;
}) {
  const visibleSlots = allSlots.filter(
    (s) => s.available || (s.unavailableReason !== "past" && s.unavailableReason !== "no_fit")
  );

  if (visibleSlots.length === 0) {
    return (
      <div
        className="py-12 text-center rounded-2xl border"
        style={{
          borderColor: theme.cardBorder,
          background: theme.cardBg,
        }}
      >
        <div
          className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center mb-3"
          style={{ background: `${accent}15` }}
        >
          <Clock className="w-6 h-6" style={{ color: accent }} />
        </div>
        <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
          Nenhum horário disponível
        </p>
        <p className="text-xs mt-1" style={{ color: theme.textMuted }}>
          Por favor, selecione outra data acima.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 sm:gap-3">
      {visibleSlots.map((slot) => {
        if (!slot.available) {
          return (
            <button
              key={slot.time}
              disabled
              className="py-3 px-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all opacity-30 cursor-not-allowed line-through"
              style={{
                borderColor: theme.cardBorder,
                background: "transparent",
                color: theme.textMuted,
              }}
            >
              {slot.time}
            </button>
          );
        }

        const isSel = selectedTime === slot.time;
        return (
          <motion.button
            key={slot.time}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onSelect(slot.time)}
            className="py-3 px-2 rounded-xl text-xs sm:text-sm font-bold border transition-all duration-200 relative cursor-pointer"
            style={{
              borderColor: isSel ? accent : theme.cardBorder,
              background: isSel
                ? theme.btnPrimaryBg || accent
                : theme.cardBg,
              color: isSel ? theme.btnPrimaryText : theme.textPrimary,
              boxShadow: isSel
                ? `0 4px 16px ${accent}40`
                : isDark
                  ? "none"
                  : "0 1px 4px rgba(0,0,0,0.05)",
            }}
          >
            {slot.time}
          </motion.button>
        );
      })}
    </div>
  );
}

// ── Step Indicator Component ─────────────────────────────────────────────────
const STEP_LABELS = ["Serviço", "Profissional", "Data & Hora", "Confirmar"];

function StepIndicator({
  step,
  accent,
  theme,
  isDark,
}: {
  step: number;
  accent: string;
  theme: any;
  isDark: boolean;
}) {
  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-3 sm:py-4">
      <div className="flex items-center justify-between relative">
        {STEP_LABELS.map((label, i) => {
          const num = i + 1;
          const done = step > num;
          const active = step === num;

          return (
            <div key={num} className="flex-1 flex flex-col items-center relative z-10">
              <div className="flex items-center w-full">
                {/* Left Line */}
                <div
                  className="flex-1 h-[2px] transition-all duration-300"
                  style={{
                    background: i === 0 ? "transparent" : step >= num ? accent : theme.cardBorder,
                    opacity: i === 0 ? 0 : 1,
                  }}
                />

                {/* Node Pill */}
                <motion.div
                  animate={{ scale: active ? 1.08 : 1 }}
                  transition={{ type: "spring", stiffness: 400, damping: 25 }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all"
                  style={{
                    background: done || active
                      ? accent
                      : isDark
                        ? "rgba(255,255,255,0.05)"
                        : "#E2E8F0",
                    color: done || active
                      ? theme.btnPrimaryText
                      : theme.textMuted,
                    border: done || active
                      ? "none"
                      : `1px solid ${theme.cardBorder}`,
                    boxShadow: "none",
                  }}
                >
                  {done ? <Check className="w-4 h-4 stroke-[2.5]" /> : num}
                </motion.div>

                {/* Right Line */}
                <div
                  className="flex-1 h-[2px] transition-all duration-300"
                  style={{
                    background:
                      i === STEP_LABELS.length - 1
                        ? "transparent"
                        : step > num
                          ? accent
                          : theme.cardBorder,
                    opacity: i === STEP_LABELS.length - 1 ? 0 : 1,
                  }}
                />
              </div>

              {/* Label */}
              <span
                className="text-[10px] sm:text-[11px] font-semibold tracking-tight mt-1.5 transition-colors hidden xs:block"
                style={{
                  color: active ? accent : done ? theme.textPrimary : theme.textMuted,
                }}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

// ── Main Component ────────────────────────────────────────────────────────────
export default function PublicStore() {
  const slugFromHook = useTenantSlug();
  const { slug: paramSlug } = useParams<{ slug?: string }>();
  const slug = slugFromHook ?? paramSlug ?? undefined;
  const { setThemeId, setCustomPalette } = useTheme();
  const { data: storeData, isLoading: loading } = usePublicStore(slug);
  const queryClient = useQueryClient();

  const tenant: any = storeData?.tenant;
  const settings: any = storeData?.settings;
  const portalTheme = useTenantPortalTheme(slug, settings, tenant);
  const rawServicesList: any[] = storeData?.services || [];
  const professionalsList: any[] = storeData?.professionals || [];
  const businessHoursList: any[] = storeData?.businessHours || [];
  const specialBusinessHoursList: any[] = storeData?.specialBusinessHours || [];

  const [bookingMode, setBookingMode] = useState<'instore' | 'home'>('instore');
  const [isHomeLocationValidated, setIsHomeLocationValidated] = useState(false);
  const [homeLocationData, setHomeLocationData] = useState<LocationWizardResult | null>(null);
  const [showModeSelectionFor, setShowModeSelectionFor] = useState<any | null>(null);
  const [inspectingService, setInspectingService] = useState<any | null>(null);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [categoryFilter, setCategoryFilter] = useState('Todos');
  const [servicePage, setServicePage] = useState(1);
  const mobileInfoRef = useRef<HTMLDivElement | null>(null);

  // Affordance de rolagem horizontal das categorias
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkCategoryScroll = useCallback(() => {
    const el = categoryScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 8);
  }, []);

  const scrollCategories = (dir: 'left' | 'right') => {
    const el = categoryScrollRef.current;
    if (!el) return;
    const distance = 220;
    el.scrollBy({ left: dir === 'left' ? -distance : distance, behavior: 'smooth' });
    setTimeout(checkCategoryScroll, 250);
  };

  const SERVICES_PER_PAGE_MOBILE = 5;
  const SERVICES_PER_PAGE_DESKTOP = 8;

  const servicesList = useMemo(() => {
    let list = rawServicesList;
    if (categoryFilter !== 'Todos') {
      list = list.filter((s: any) => s.category === categoryFilter);
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      list = list.filter((s: any) => s.name.toLowerCase().includes(q));
    }
    return list;
  }, [rawServicesList, categoryFilter, searchQuery]);

  const uniqueCategories = useMemo(() => {
    const cats = new Set(rawServicesList.filter((s: any) => s.category).map((s: any) => s.category));
    return Array.from(cats) as string[];
  }, [rawServicesList]);

  useEffect(() => {
    const t = setTimeout(checkCategoryScroll, 120);
    window.addEventListener('resize', checkCategoryScroll);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', checkCategoryScroll);
    };
  }, [checkCategoryScroll, uniqueCategories]);

  const mobileServicePages = Math.max(1, Math.ceil(servicesList.length / SERVICES_PER_PAGE_MOBILE));
  const desktopServicePages = Math.max(1, Math.ceil(servicesList.length / SERVICES_PER_PAGE_DESKTOP));

  const visibleMobileServices = useMemo(
    () => servicesList.slice((servicePage - 1) * SERVICES_PER_PAGE_MOBILE, servicePage * SERVICES_PER_PAGE_MOBILE),
    [servicesList, servicePage]
  );

  const visibleDesktopServices = useMemo(
    () => servicesList.slice((servicePage - 1) * SERVICES_PER_PAGE_DESKTOP, servicePage * SERVICES_PER_PAGE_DESKTOP),
    [servicesList, servicePage]
  );

  useEffect(() => {
    setServicePage(1);
  }, [categoryFilter]);

  useEffect(() => {
    const maxPage = window.innerWidth < 768 ? mobileServicePages : desktopServicePages;
    if (servicePage > maxPage) setServicePage(maxPage);
  }, [servicePage, mobileServicePages, desktopServicePages]);

  const scrollToMobileInfo = useCallback(() => {
    mobileInfoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Formatação de duração: minutos -> horas e minutos (ex: 60 min -> 1h, 90 min -> 1h 30min)
  const formatDuration = (minutes: number | null | undefined): string => {
    if (!minutes || minutes <= 0) return '0 min';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs > 0 && mins > 0) return `${hrs}h ${mins}min`;
    if (hrs > 0) return `${hrs}h`;
    return `${mins} min`;
  };

  const Pagination = ({ totalPages }: { totalPages: number }) => {
    if (totalPages <= 1) return null;
    return (
      <div className="flex items-center justify-center gap-2 py-4">
        <button
          type="button"
          onClick={() => {
            setServicePage((p) => Math.max(1, p - 1));
            categoryScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
          disabled={servicePage === 1}
          className="w-10 h-10 rounded-2xl border flex items-center justify-center disabled:opacity-20 transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-sm"
          style={{ borderColor: cardBorderColor, background: cardBackground, color: theme.textPrimary }}
          aria-label="Página anterior"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
          <button
            key={page}
            type="button"
            onClick={() => {
              setServicePage(page);
              categoryScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            className="w-10 h-10 rounded-2xl text-xs font-bold transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-sm"
            style={{
              background: page === servicePage ? accent : "transparent",
              color: page === servicePage ? theme.btnPrimaryText : theme.textSecondary,
              border: `1px solid ${page === servicePage ? accent : cardBorderColor}`,
            }}
            aria-label={`Página ${page}`}
            aria-current={page === servicePage ? "page" : undefined}
          >
            {page}
          </button>
        ))}

        <button
          type="button"
          onClick={() => {
            setServicePage((p) => Math.min(totalPages, p + 1));
            categoryScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
          disabled={servicePage === totalPages}
          className="w-10 h-10 rounded-2xl border flex items-center justify-center disabled:opacity-20 transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-sm"
          style={{ borderColor: cardBorderColor, background: cardBackground, color: theme.textPrimary }}
          aria-label="Próxima página"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    );
  };

  // Theme setup directly using preset defaults (Classic, Noir, Elegant)
  const theme = useMemo(() => {
    const presetId = settings?.theme_preset || "elegant";
    const base = getThemeById(presetId);
    if (!settings?.custom_palette) return base;

    const palette = { ...settings.custom_palette, primary: normalizeAccentColor(settings.custom_palette.primary) };
    let btnTextColor = base.btnPrimaryText;
    if (palette.primary) {
      const hex = palette.primary.replace("#", "");
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      const rVal = isNaN(r) ? 201 : r;
      const gVal = isNaN(g) ? 150 : g;
      const bVal = isNaN(b) ? 59 : b;
      const lum = 0.2126 * rVal + 0.7152 * gVal + 0.0722 * bVal;
      // If user has explicitly set btnTextColor override, respect it
      btnTextColor = palette.btnTextColor || (lum > 145 ? "#0F172A" : "#FFFFFF");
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
        calendarActiveBg: palette.primary,
        calendarActiveText: btnTextColor,
        calendarAvailableBg: `${palette.primary}18`,
        shadowAccent: 'none',
      }),
    };
  }, [settings?.theme_preset, settings?.custom_palette]);

  useEffect(() => {
    if (settings?.theme_preset) setThemeId(settings.theme_preset);
    if (settings?.custom_palette) setCustomPalette(settings.custom_palette);
    else setCustomPalette(undefined);
  }, [settings?.theme_preset, settings?.custom_palette, setThemeId, setCustomPalette]);

  // ── State ──────────────────────────────────────────────────────────────────
  const [step, setStep] = useState(1);
  const stepRef = useRef(1);

  // Sincroniza o passo atual com a URL (hash) para suportar o botão voltar do navegador
  useEffect(() => {
    stepRef.current = step;
    const currentHash = window.location.hash;
    const expectedHash = step === 1 ? '' : `#passo-${step}`;

    if (currentHash !== expectedHash) {
      if (step === 1) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else {
        window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${expectedHash}`);
      }
    }
  }, [step]);

  useEffect(() => {
    const handlePopState = () => {
      const hash = window.location.hash;
      let newStep = 1;
      if (hash.startsWith('#passo-')) {
        newStep = parseInt(hash.replace('#passo-', '')) || 1;
      }
      if (newStep !== stepRef.current) {
        setStep(newStep);
      }
    };

    // Se a pessoa carregar a página já com um hash de passo, limpamos para forçar a iniciar no passo 1 e não quebrar o fluxo
    if (window.location.hash.startsWith('#passo-')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [selectedService, setSelectedService] = useState<any | null>(null);
  const [additionalServices, setAdditionalServices] = useState<any[]>([]);
  const [showAddServicePicker, setShowAddServicePicker] = useState(false);
  const [addServiceFeedback, setAddServiceFeedback] = useState<string | null>(null);
  const [addServiceSearch, setAddServiceSearch] = useState("");
  const bookingAttemptKeyRef = useRef<string>("");

  const allowMultipleServices = Boolean((settings as any)?.allow_multiple_services);

  const selectedServicesList = useMemo(
    () => (selectedService ? [selectedService, ...additionalServices] : []),
    [selectedService, additionalServices]
  );

  const allServicesLabel = useMemo(
    () => selectedServicesList.map((s: any) => s?.name).filter(Boolean).join(" + "),
    [selectedServicesList]
  );

  const totalDurationMinutes = useMemo(() => {
    const baseDur = selectedServicesList.reduce(
      (sum: number, s: any) => sum + (Number(s?.duration_minutes) || 30),
      0
    );
    const interBuffers = selectedServicesList
      .slice(0, -1)
      .reduce((sum: number, s: any) => sum + (Number(s?.buffer_minutes) || 0), 0);
    return baseDur + interBuffers;
  }, [selectedServicesList]);

  // Limpa serviços adicionais se o serviço principal mudar ou se o salão desabilitar a opção
  const prevPrimaryServiceIdRef = useRef<string | null>(null);
  useEffect(() => {
    const curId = selectedService?.id ?? null;
    if (prevPrimaryServiceIdRef.current !== null && prevPrimaryServiceIdRef.current !== curId) {
      setAdditionalServices([]);
      setShowAddServicePicker(false);
      setAddServiceFeedback(null);
      setAddServiceSearch("");
    }
    prevPrimaryServiceIdRef.current = curId;
  }, [selectedService?.id]);

  useEffect(() => {
    if (!allowMultipleServices && additionalServices.length > 0) {
      setAdditionalServices([]);
      setShowAddServicePicker(false);
      setAddServiceFeedback(null);
    }
  }, [allowMultipleServices, additionalServices.length]);

  useEffect(() => {
    if (bookingMode === "home") {
      setAdditionalServices((prev) => prev.filter((s: any) => s?.service_mode !== "instore"));
    }
  }, [bookingMode]);

  const maxHomeRadiusKm = useMemo(() => {
    let list = professionalsList.filter((p: any) => p.status === 'active' || p.active);
    list = list.filter((p: any) => p.offers_home_service);

    if (selectedService && storeData?.professionalServices && storeData.professionalServices.length > 0) {
      const allowedProIds = storeData.professionalServices
        .filter((ps: any) => ps.service_id === selectedService.id)
        .map((ps: any) => ps.professional_id);
      const proIdsWithAnyMapping = [...new Set(storeData.professionalServices.map((ps: any) => ps.professional_id))];
      list = list.filter((p: any) => {
        if (!proIdsWithAnyMapping.includes(p.id)) return true;
        return allowedProIds.includes(p.id);
      });
    }

    if (list.length === 0) return 0;

    const effectiveRadii = list.map((p: any) => Number(p.max_home_distance_km) || 0);
    return Math.max(...effectiveRadii);
  }, [professionalsList, selectedService, storeData?.professionalServices]);

  const [selectedPro, setSelectedPro] = useState<any | "any" | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);

  // Se o cliente voltar à Etapa 2 e escolher um profissional específico que não realiza algum serviço adicional, remove o extra incompatível
  useEffect(() => {
    if (!selectedPro || selectedPro === "any" || additionalServices.length === 0) return;
    const proSvcs = storeData?.professionalServices || [];
    const linkedIds = proSvcs
      .filter((ps: any) => ps.professional_id === selectedPro.id)
      .map((ps: any) => ps.service_id);
    if (linkedIds.length === 0) return;
    const allowedSet = new Set(linkedIds);
    setAdditionalServices((prev) => {
      const next = prev.filter((s: any) => allowedSet.has(s.id));
      return next.length === prev.length ? prev : next;
    });
  }, [selectedPro, storeData?.professionalServices, additionalServices.length]);

  // Resolve os horários de funcionamento da semana de referência (hoje ou data selecionada)
  // para que o quadro "Horários de Funcionamento" na loja pública também exiba o Horário Especial ativo.
  const displayBusinessHoursList = useMemo(() => {
    if (!businessHoursList.length) return [];
    if (!specialBusinessHoursList.length) return businessHoursList;
    const refDate = startOfDay(selectedDate || new Date());
    const refWeekday = refDate.getDay();
    const weekSunday = addDays(refDate, -refWeekday);
    return [0, 1, 2, 3, 4, 5, 6]
      .map((wd) => {
        const dayDate = addDays(weekSunday, wd);
        return resolveEffectiveBusinessHoursForDate(
          dayDate,
          businessHoursList,
          specialBusinessHoursList
        );
      })
      .filter(Boolean);
  }, [businessHoursList, specialBusinessHoursList, selectedDate]);
  const [customerName, setCustomerName] = useState(() => {
    try {
      const saved = localStorage.getItem("raffros_client_contact_v1");
      return saved ? JSON.parse(saved)?.name || "" : "";
    } catch {
      return "";
    }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try {
      const saved = localStorage.getItem("raffros_client_contact_v1");
      return saved ? JSON.parse(saved)?.phone || "" : "";
    } catch {
      return "";
    }
  });
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [showNotesInput, setShowNotesInput] = useState(false);
  const [paymentScope, setPaymentScope] = useState<PaymentScope>("partial");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [isProcessing, setIsProcessing] = useState(false);
  const [loadingPhraseIdx, setLoadingPhraseIdx] = useState(0);

  const PIX_LOADING_PHRASES = [
    "Gerando QR Code PIX…",
    "Preparando seu Pix…",
    "Conectando com segurança…",
    "Só mais um instante…",
    "Quase lá…",
  ];
  const CARD_LOADING_PHRASES = [
    "Abrindo checkout seguro…",
    "Conectando ao Mercado Pago…",
    "Só mais um instante…",
    "Quase lá…",
  ];

  useEffect(() => {
    if (!isProcessing || paymentScope === "local") {
      setLoadingPhraseIdx(0);
      return;
    }
    const phrases = paymentMethod === "pix" ? PIX_LOADING_PHRASES : CARD_LOADING_PHRASES;
    setLoadingPhraseIdx(0);
    const timer = window.setInterval(() => {
      setLoadingPhraseIdx((prev) => (prev < phrases.length - 1 ? prev + 1 : 0));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [isProcessing, paymentScope, paymentMethod]);

  const activeLoadingText =
    paymentScope === "local"
      ? "Confirmando…"
      : paymentMethod === "pix"
        ? PIX_LOADING_PHRASES[loadingPhraseIdx % PIX_LOADING_PHRASES.length]
        : CARD_LOADING_PHRASES[loadingPhraseIdx % CARD_LOADING_PHRASES.length];
  const [errorMsg, setErrorMsg] = useState("");
  const [phoneFieldError, setPhoneFieldError] = useState("");
  const [nameFieldError, setNameFieldError] = useState("");
  const [bookingCode, setBookingCode] = useState<string | null>(null);
  const [showInfoSheet, setShowInfoSheet] = useState(false);
  const [showMapModal, setShowMapModal] = useState(false);

  // Bloqueia o scroll da página de fundo enquanto qualquer popup/sheet da loja pública estiver aberto
  useLockBodyScroll(
    Boolean(
      showModeSelectionFor ||
      inspectingService ||
      showInfoModal ||
      showInfoSheet ||
      showMapModal ||
      (showAddServicePicker && step === 4 && allowMultipleServices)
    )
  );
  const [mapZoom, setMapZoom] = useState(16);
  const [hasScrolledDates, setHasScrolledDates] = useState(false);
  const [visibleDaysLimit, setVisibleDaysLimit] = useState(INITIAL_CAROUSEL_DAYS_CAP);
  const [hasOpenedSheet, setHasOpenedSheet] = useState(false);

  const stripePaymentRef = useRef<StripeLivePaymentHandle | null>(null);
  const step4Ref = useRef<HTMLDivElement>(null);
  const inputsRef = useRef<HTMLDivElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // ── Raffros Analytics: Portal Funnel, Dwell & Interaction Tracking ─────────
  const portalDwellRef = useRef<ActiveDwellTracker>(new ActiveDwellTracker(60000));
  const stepDwellRef = useRef<ActiveDwellTracker>(new ActiveDwellTracker(60000));
  const lastTrackedStepRef = useRef<number>(1);
  const completedBookingRef = useRef<boolean>(false);

  const getStepKey = (s: number) => {
    if (s === 1) return "service_step";
    if (s === 2) return "professional_step";
    if (s === 3) return "datetime_step";
    if (s === 4) return "checkout_step";
    return "completed";
  };

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo) return;
    const tid = tenant.id;
    portalDwellRef.current.reset();
    stepDwellRef.current.reset();

    trackEvent("portal_view", {
      eventType: "page_view",
      source: "portal",
      tenantId: tid,
      stepName: "service_step",
      elementId: "portal_entry",
      metadata: { label: "Acesso ao Portal Público", slug: tenant.slug },
    });

    const onInteract = () => {
      portalDwellRef.current.recordInteraction();
      stepDwellRef.current.recordInteraction();
    };

    window.addEventListener("pointerdown", onInteract, { passive: true });
    window.addEventListener("scroll", onInteract, { passive: true });
    window.addEventListener("keydown", onInteract, { passive: true });

    const onPageHide = () => {
      const totalActiveMs = portalDwellRef.current.getActiveDurationMs();
      const currentStep = stepRef.current;
      if (!completedBookingRef.current && currentStep >= 2 && currentStep < 5) {
        trackEvent("booking_abandoned", {
          eventType: "click",
          source: "portal",
          tenantId: tid,
          stepName: getStepKey(currentStep),
          durationMs: totalActiveMs,
          elementId: `abandon_step_${currentStep}`,
          metadata: { label: `Desistência na etapa ${currentStep}`, last_step: currentStep },
        });
      }
    };

    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("scroll", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [tenant?.id, tenant?.isDemo, tenant?.slug]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo) return;
    const prevStep = lastTrackedStepRef.current;
    if (prevStep !== step) {
      const stepDurationMs = stepDwellRef.current.reset();
      if (stepDurationMs > 300) {
        trackEvent("portal_step_dwell", {
          eventType: "page_view",
          source: "portal",
          tenantId: tenant.id,
          stepName: getStepKey(prevStep),
          durationMs: stepDurationMs,
          metadata: { label: `Tempo na etapa ${prevStep}`, step: prevStep },
          dedupeWindowMs: 100,
        });
      }
      lastTrackedStepRef.current = step;
    }
    if (step === 5) {
      completedBookingRef.current = true;
    }
  }, [step, tenant?.id, tenant?.isDemo]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo || !selectedService) return;
    trackEvent("service_selected", {
      eventType: "click",
      source: "portal",
      tenantId: tenant.id,
      stepName: "service_step",
      elementId: `service_${selectedService.id}`,
      metadata: {
        label: `Serviço: ${selectedService.name}`,
        service_id: selectedService.id,
        service_name: selectedService.name,
        price: selectedService.price,
      },
    });
  }, [selectedService, tenant?.id, tenant?.isDemo]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo || !selectedPro) return;
    const proLabel = selectedPro === "any" ? "Qualquer profissional" : selectedPro.name || "Profissional";
    trackEvent("professional_selected", {
      eventType: "click",
      source: "portal",
      tenantId: tenant.id,
      stepName: "professional_step",
      elementId: selectedPro === "any" ? "pro_any" : `pro_${selectedPro.id}`,
      metadata: {
        label: `Profissional: ${proLabel}`,
        professional_id: selectedPro === "any" ? "any" : selectedPro.id,
        professional_name: proLabel,
      },
    });
  }, [selectedPro, tenant?.id, tenant?.isDemo]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo || !selectedDate) return;
    trackEvent("date_selected", {
      eventType: "click",
      source: "portal",
      tenantId: tenant.id,
      stepName: "datetime_step",
      elementId: "calendar_day",
      metadata: {
        label: "Seleção de Data",
        date_iso: format(selectedDate, "yyyy-MM-dd"),
      },
    });
  }, [selectedDate, tenant?.id, tenant?.isDemo]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo || !selectedTime) return;
    trackEvent("time_selected", {
      eventType: "click",
      source: "portal",
      tenantId: tenant.id,
      stepName: "datetime_step",
      elementId: `slot_${selectedTime}`,
      durationMs: portalDwellRef.current.getActiveDurationMs(),
      metadata: {
        label: `Horário ${selectedTime}`,
        time_slot: selectedTime,
      },
    });
  }, [selectedTime, tenant?.id, tenant?.isDemo]);

  useEffect(() => {
    if (!tenant?.id || tenant?.isDemo || step !== 4) return;
    trackEvent("payment_method_selected", {
      eventType: "click",
      source: "portal",
      tenantId: tenant.id,
      stepName: "checkout_step",
      elementId: `pay_${paymentScope}_${paymentMethod}`,
      metadata: {
        label: `Pagamento: ${paymentScope === "local" ? "No Local" : paymentMethod.toUpperCase()}`,
        payment_scope: paymentScope,
        payment_method: paymentScope === "local" ? "local" : paymentMethod,
      },
    });
  }, [paymentScope, paymentMethod, step, tenant?.id, tenant?.isDemo]);
  const timeSlotsRef = useRef<HTMLDivElement>(null);
  const confirmBtnRef = useRef<HTMLDivElement>(null);

  // Auto-scroll suave para o topo ao entrar na Etapa 4 (mantendo visão limpa e sem cortes)
  useEffect(() => {
    if (step === 4) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [step]);

  useEffect(() => {
    if (step === 3 && selectedDate) {
      setTimeout(() => {
        timeSlotsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 300);
    }
  }, [selectedDate, step]);

  useEffect(() => {
    if (step === 3 && selectedTime) {
      setTimeout(() => {
        confirmBtnRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 300);
    }
  }, [selectedTime, step]);

  // Favicon
  useEffect(() => {
    if (settings?.logo_url) {
      const link: HTMLLinkElement =
        document.querySelector("link[rel*='icon']") || document.createElement("link");
      link.type = "image/x-icon";
      link.rel = "icon";
      link.href = settings.logo_url;
      document.head.appendChild(link);
    }
  }, [settings?.logo_url]);

  // Geo
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<"idle" | "loading" | "denied" | "ok" | "ignored">("idle");
  const todayWeekday = new Date().getDay();

  const storeCoords = useMemo(
    () => ({
      lat: settings?.latitude || -20.4433088,
      lng: settings?.longitude || -40.3535541,
    }),
    [settings]
  );

  const geocodeAndCheckDistance = async (address: string) => {
    if (!settings?.latitude || !settings?.longitude) return 0;
    try {

      setErrorMsg("");
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}`);
      const data = await res.json();
      if (!data || data.length === 0) {
        setErrorMsg("Não encontramos este endereço. Verifique se está digitado corretamente.");
        return null;
      }
      const clientLat = parseFloat(data[0].lat);
      const clientLng = parseFloat(data[0].lon);
      const dist = haversineKm({ lat: clientLat, lng: clientLng }, storeCoords);

      if (settings?.home_service_radius_km && dist > settings.home_service_radius_km) {
        setErrorMsg(`Endereço fora da área de cobertura do salão (máximo ${settings.home_service_radius_km} km).`);
        return null;
      }



      return dist;
    } catch (err) {
      setErrorMsg("Erro ao validar endereço. Tente novamente.");
      return null;
    } finally {

    }
  };

  const requestLocation = useCallback(() => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      setGeoStatus("denied");
      return;
    }
    setGeoStatus("loading");

    let isResolved = false;
    const timer = setTimeout(() => {
      if (!isResolved) {
        isResolved = true;
        setGeoStatus("denied");
      }
    }, 4500);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (isResolved) return;
          isResolved = true;
          clearTimeout(timer);
          setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setGeoStatus("ok");
        },
        (err) => {
          if (isResolved) return;
          isResolved = true;
          clearTimeout(timer);
          console.warn("Geolocation denied:", err.message);
          setGeoStatus("denied");
        },
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
      );
    } catch {
      isResolved = true;
      clearTimeout(timer);
      setGeoStatus("denied");
    }
  }, []);

  const phoneFormat = usePhoneFormat("pt");

  // Derived styles & Contrast Tokens
  const accent = normalizeAccentColor(settings?.custom_palette?.primary) || theme.accent;
  const contrast = useMemo(() => getThemeContrastEngine(theme), [theme]);
  const isDark = contrast.isDark;
  const storeName = settings?.fantasy_name || tenant?.name || "";

  useIOSStatusBarColor(theme.bg || (isDark ? "#0B0B0D" : "#F6F7FB"));

  useEffect(() => {
    const prev = document.documentElement.getAttribute("data-theme-mode");
    document.documentElement.setAttribute("data-theme-mode", isDark ? "dark" : "light");
    return () => {
      if (prev) document.documentElement.setAttribute("data-theme-mode", prev);
    };
  }, [isDark]);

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

  // Apple iOS 26 / iPhone 17 Liquid Glass tokens (inspirado diretamente em iOS 26 real)
  const canvasBg = isDark
    ? `radial-gradient(ellipse 90% 55% at 50% -10%, color-mix(in srgb, ${accent} 16%, transparent), transparent 62%), ${theme.bg}`
    : `radial-gradient(ellipse 95% 55% at 50% -8%, color-mix(in srgb, ${accent} 8%, transparent), transparent 60%), radial-gradient(ellipse 65% 45% at 95% 45%, color-mix(in srgb, ${accent} 5%, transparent), transparent 60%), ${theme.bg || "#F6F7FB"}`;
  const sidebarBackground = isDark
    ? `color-mix(in srgb, ${theme.sidebarBg || "#141414"} 74%, transparent)`
    : `color-mix(in srgb, ${theme.sidebarBg || "#FFFFFF"} 80%, transparent)`;
  const cardBackground = isDark
    ? `color-mix(in srgb, ${theme.cardBg || "#141414"} 66%, transparent)`
    : `color-mix(in srgb, ${theme.cardBg || "#FFFFFF"} 78%, transparent)`;
  const cardBorderColor = isDark
    ? "rgba(255, 255, 255, 0.14)"
    : `color-mix(in srgb, ${theme.border || "#E2E8F0"} 52%, rgba(15, 23, 42, 0.06))`;
  const cardShadowStyle = isDark
    ? "inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.20), 0 14px 36px -12px rgba(0, 0, 0, 0.52)"
    : "inset 0 0 0 1px rgba(255, 255, 255, 0.86), inset 0 1.5px 1px rgba(255, 255, 255, 1), 0 10px 30px -10px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.035)";
  const modalScrimBg = isDark ? "rgba(0, 0, 0, 0.54)" : "rgba(15, 23, 42, 0.12)";
  const glassCardBackdrop: React.CSSProperties = {
    backdropFilter: isDark
      ? "saturate(200%) blur(26px) brightness(1.08)"
      : "saturate(185%) blur(24px) brightness(1.05)",
    WebkitBackdropFilter: isDark
      ? "saturate(200%) blur(26px) brightness(1.08)"
      : "saturate(185%) blur(24px) brightness(1.05)",
  };
  const glassSheetStyle: React.CSSProperties = {
    background: isDark
      ? `color-mix(in srgb, ${theme.cardBg || "#141418"} 82%, transparent)`
      : `color-mix(in srgb, ${theme.cardBg || "#FFFFFF"} 84%, transparent)`,
    backdropFilter: isDark
      ? "saturate(210%) blur(32px) brightness(1.10)"
      : "saturate(195%) blur(30px) brightness(1.06)",
    WebkitBackdropFilter: isDark
      ? "saturate(210%) blur(32px) brightness(1.10)"
      : "saturate(195%) blur(30px) brightness(1.06)",
    border: `1px solid ${isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.08)"}`,
    boxShadow: isDark
      ? "inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 28px 64px -16px rgba(0, 0, 0, 0.72)"
      : "inset 0 0 0 1px rgba(255, 255, 255, 0.88), inset 0 1.5px 1px rgba(255, 255, 255, 1), inset 0 -1px 1px rgba(255, 255, 255, 0.6), 0 20px 50px -12px rgba(15, 23, 42, 0.14)",
  };

  const storeAddress = useMemo(() => {
    if (settings?.full_address && settings.full_address.trim()) return settings.full_address.trim();
    const parts = [
      settings?.address
        ? `${settings.address}${settings.street_number ? `, ${settings.street_number}` : ""}`
        : "",
      settings?.complement ? `(${settings.complement})` : "",
      settings?.neighborhood,
      settings?.city ? `${settings.city}${settings.state ? ` - ${settings.state}` : ""}` : "",
      settings?.zip_code ? `CEP ${settings.zip_code}` : "",
      "Brasil",
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(", ");
    return settings?.address || "";
  }, [settings]);

  const hasLocationInfo = Boolean(storeAddress || settings?.map_link);
  const storePhone = settings?.phone || settings?.whatsapp_number;

  let storeInsta = settings?.instagram ? settings.instagram.replace("@", "").trim() : null;
  if (storeInsta?.includes("instagram.com/")) {
    storeInsta = storeInsta.split("instagram.com/")[1].replace("/", "");
  }

  const travelFee = (() => {
    if (bookingMode !== 'home' || !selectedPro || selectedPro === 'any') return 0;

    // Professional specific fee (per_km or fixed)
    if (selectedPro.home_fee_type === 'per_km') {
      return (selectedPro.home_fee_per_km || 0) * (homeLocationData?.distanceKm ?? 0);
    }
    return selectedPro.home_fee || 0;
  })();

  const servicesPriceSubtotal = selectedServicesList.reduce(
    (sum: number, s: any) => sum + Number(s?.price ?? 0),
    0
  );
  const serviceHomeExtra =
    bookingMode === "home"
      ? selectedServicesList.reduce((sum: number, s: any) => sum + Number(s?.home_price_extra ?? 0), 0)
      : 0;
  const total = servicesPriceSubtotal + serviceHomeExtra + travelFee;
  const depositPct = (settings?.deposit_percentage ?? 50) / 100;
  const amountPaid = paymentScope === "full" ? total : paymentScope === "partial" ? Number((total * depositPct).toFixed(2)) : 0;

  const amountDue = Math.max(0, Number((total - amountPaid).toFixed(2)));
  const proName = selectedPro === "any" ? "Qualquer profissional" : selectedPro?.name ?? "";

  const allowedPaymentScopes = useMemo((): { key: PaymentScope; label: string; desc: string }[] => {
    let allowLocal = true,
      allowDeposit = true,
      allowFull = true;

    if (settings?.payment_methods) {
      const pm = settings.payment_methods;
      allowLocal = pm.pay_local ?? true;
      allowDeposit = pm.partial_50 ?? true;
      allowFull = pm.full_100 ?? false;
    } else if (settings?.booking_payment_mode) {
      const pm = settings.booking_payment_mode as string;
      try {
        if (pm.startsWith("{")) {
          const parsed = JSON.parse(pm);
          allowLocal = parsed.local !== false;
          allowDeposit = parsed.deposit !== false;
          allowFull = parsed.full !== false;
        } else {
          allowLocal = pm === "local" || pm === "client_choice";
          allowDeposit = pm === "deposit" || pm === "client_choice";
          allowFull = pm === "full" || pm === "client_choice";
          if (!allowLocal && !allowDeposit && !allowFull) {
            allowLocal = true;
            allowDeposit = true;
            allowFull = true;
          }
        }
      } catch {
        allowLocal = true;
        allowDeposit = true;
        allowFull = true;
      }
    }

    const depositPct = settings?.deposit_percentage || 50;
    const isStripeActive = storeData?.isStripeEnabled === true;
    if (!isStripeActive) {
      allowDeposit = false;
      allowFull = false;
      allowLocal = true;
    }

    const all: { key: PaymentScope; label: string; desc: string }[] = [];
    if (allowDeposit)
      all.push({
        key: "partial",
        label: `Entrada ${depositPct}%`,
        desc: money(total * (depositPct / 100)),
      });
    if (allowFull) all.push({ key: "full", label: "Total agora", desc: money(total) });
    if (allowLocal) all.push({ key: "local", label: "No local", desc: "Pagar após atendimento" });
    if (all.length === 0) all.push({ key: "local", label: "No local", desc: "Pagar após atendimento" });
    return all;
  }, [
    settings?.payment_methods,
    settings?.booking_payment_mode,
    settings?.deposit_percentage,
    total,
    storeData?.isStripeEnabled,
  ]);

  useEffect(() => {
    if (step === 4 && allowedPaymentScopes.length > 0) {
      const isCurrentAllowed = allowedPaymentScopes.some((o) => o.key === paymentScope);
      if (!isCurrentAllowed) {
        setPaymentScope(allowedPaymentScopes[0].key);
      }
    }
    if (step === 5) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [step, allowedPaymentScopes, paymentScope]);

  // Recuperação automática quando o cliente sai para o Checkout do Mercado Pago (Cartão)
  // e retorna usando o botão "Voltar" do navegador/celular ou clicando em "Voltar e tentar novamente"
  useEffect(() => {
    if (!tenant?.id || !rawServicesList.length) return;

    const checkReturnedMercadoPagoCheckout = async () => {
      let draft: any = null;
      try {
        const raw = sessionStorage.getItem("raffros_pending_mp_checkout_v1");
        if (!raw) return;
        draft = JSON.parse(raw);
      } catch {
        return;
      }

      if (!draft || !draft.bookingId) return;
      if (draft.slug && slug && draft.slug !== slug) return;

      // Ignora rascunhos com mais de 45 minutos
      if (draft.timestamp && Date.now() - Number(draft.timestamp) > 45 * 60 * 1000) {
        try {
          sessionStorage.removeItem("raffros_pending_mp_checkout_v1");
        } catch { }
        return;
      }

      try {
        sessionStorage.removeItem("raffros_pending_mp_checkout_v1");
      } catch { }

      // Restaura as seleções do cliente na tela
      if (draft.serviceId) {
        const foundSvc = rawServicesList.find((s: any) => s.id === draft.serviceId);
        if (foundSvc) setSelectedService(foundSvc);
      }
      if (Array.isArray(draft.additionalServiceIds) && draft.additionalServiceIds.length > 0) {
        const restoredExtras = draft.additionalServiceIds
          .map((id: string) => rawServicesList.find((s: any) => s.id === id))
          .filter(Boolean);
        setAdditionalServices(restoredExtras);
      }
      if (draft.proId) {
        if (draft.proId === "any") {
          setSelectedPro("any");
        } else {
          const foundPro = professionalsList.find((p: any) => p.id === draft.proId);
          if (foundPro) setSelectedPro(foundPro);
        }
      }
      if (draft.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(draft.dateIso)) {
        const [yy, mm, dd] = draft.dateIso.split("-").map(Number);
        if (yy && mm && dd) setSelectedDate(new Date(yy, mm - 1, dd));
      }
      if (draft.time) setSelectedTime(draft.time);
      if (draft.customerName) setCustomerName(draft.customerName);
      if (draft.customerPhone) setCustomerPhone(draft.customerPhone);
      if (draft.customerEmail) setCustomerEmail(draft.customerEmail);
      if (draft.customerNotes) setCustomerNotes(draft.customerNotes);
      if (draft.bookingMode === "home" || draft.bookingMode === "instore") {
        setBookingMode(draft.bookingMode);
      }
      if (draft.homeLocationData) {
        setHomeLocationData(draft.homeLocationData);
        setIsHomeLocationValidated(true);
      }
      if (draft.paymentScope) setPaymentScope(draft.paymentScope);
      if (draft.paymentMethod === "pix" || draft.paymentMethod === "card") {
        setPaymentMethod(draft.paymentMethod);
      }

      if (draft.alreadyAborted) {
        setIsProcessing(false);
        setStep(4);
        if (slug) {
          queryClient.invalidateQueries({ queryKey: PUBLIC_STORE_QUERY_KEY(slug) });
        }
        setErrorMsg(
          draft.failureNotice ||
          "O pagamento não foi concluído no Mercado Pago. Nenhuma cobrança foi realizada — você pode tentar novamente ou escolher outra forma de pagamento."
        );
        return;
      }

      setIsProcessing(true);
      try {
        const { data: confirmData } = await supabase.functions.invoke("create-payment-intent", {
          body: {
            action: "confirm_booking",
            bookingId: draft.bookingId,
            paymentIntentId: draft.paymentIntentId || undefined,
            abortIfUnpaid: true,
          },
        });

        if (slug) {
          queryClient.invalidateQueries({ queryKey: PUBLIC_STORE_QUERY_KEY(slug) });
        }

        if (confirmData?.confirmed === true) {
          completedBookingRef.current = true;
          setBookingCode(confirmData.order_number || draft.orderNumber);
          setErrorMsg("");
          setStep(5);
        } else {
          setStep(4);
          setErrorMsg(
            confirmData?.error ||
            "O pagamento não foi concluído no Mercado Pago. Nenhuma cobrança foi realizada — você pode tentar novamente ou escolher outra forma de pagamento."
          );
        }
      } catch {
        setStep(4);
        setErrorMsg(
          "O pagamento não foi concluído no Mercado Pago. Nenhuma cobrança foi realizada — você pode tentar novamente."
        );
      } finally {
        setIsProcessing(false);
      }
    };

    checkReturnedMercadoPagoCheckout();

    const handlePageShow = () => {
      checkReturnedMercadoPagoCheckout();
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [tenant?.id, rawServicesList, professionalsList, slug, queryClient]);

  const distanceKm = useMemo(
    () => (userPos ? haversineKm(userPos, storeCoords) : null),
    [userPos, storeCoords]
  );

  const maxAdvanceDays = useMemo(
    () => resolveMaxAdvanceDays((settings as any)?.max_advance_days, !!settings),
    [settings]
  );

  // Caso o limite de antecedência mude em tempo real enquanto a tela está aberta,
  // garante que nenhuma data fora da janela continue selecionada.
  useEffect(() => {
    if (selectedDate && !isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) {
      setSelectedDate(null);
      setSelectedTime(null);
    }
  }, [selectedDate, maxAdvanceDays]);

  const horizonData = useMemo(
    () =>
      buildHorizonDateList({
        maxAdvanceDays,
        visibleCount: visibleDaysLimit,
        selectedDate,
      }),
    [maxAdvanceDays, visibleDaysLimit, selectedDate]
  );

  const availableDays = useMemo(() => {
    const blockedList = storeData?.professionalBlockedTimes || [];
    const specialHoursList = storeData?.specialBusinessHours || [];
    const targetPros =
      selectedPro && selectedPro !== "any"
        ? [selectedPro]
        : professionalsList.filter((p: any) => p.status === 'active' || !p.status);

    return horizonData.dates.map((d) => {
      const h = resolveEffectiveBusinessHoursForDate(d, businessHoursList, specialHoursList);
      if (h?.is_open !== true) {
        return { date: d, isOpen: false };
      }

      if (targetPros.length > 0 && blockedList.length > 0) {
        const [oh, om] = (h.open_time || "08:00").slice(0, 5).split(":").map(Number);
        const [ch, cm] = (h.close_time || "20:00").slice(0, 5).split(":").map(Number);
        const workStart = new Date(d);
        workStart.setHours(oh || 8, om || 0, 0, 0);
        const workEnd = new Date(d);
        workEnd.setHours(ch || 20, cm || 0, 0, 0);

        const allTargetProsBlockedAllDay = targetPros.every((pro: any) =>
          blockedList.some((blk: any) => {
            if (blk.professional_id && blk.professional_id !== pro.id) return false;
            const bStart = new Date(blk.starts_at || blk.start_at).getTime();
            const bEnd = new Date(blk.ends_at || blk.end_at).getTime();
            return bStart <= workStart.getTime() && bEnd >= workEnd.getTime();
          })
        );

        if (allTargetProsBlockedAllDay) {
          return { date: d, isOpen: false };
        }
      }

      return { date: d, isOpen: true };
    });
  }, [horizonData.dates, businessHoursList, storeData?.specialBusinessHours, storeData?.professionalBlockedTimes, selectedPro, professionalsList]);

  // Se o salão estiver em "Sem limite" ou personalizado > 365 dias e o cliente escolher uma data além de 360 dias,
  // busca sob demanda agendamentos e bloqueios daquele dia para evitar conflitos.
  const isFarFutureSelection = useMemo(() => {
    if (!selectedDate || tenant?.isDemo) return false;
    return differenceInCalendarDays(startOfDay(selectedDate), startOfDay(new Date())) >= 360;
  }, [selectedDate, tenant?.isDemo]);

  const { data: farFutureDayData } = useQuery({
    queryKey: [
      "publicStoreFarDay",
      tenant?.id ?? "",
      selectedDate ? format(selectedDate, "yyyy-MM-dd") : "",
    ],
    enabled: !!tenant?.id && isFarFutureSelection && !!selectedDate,
    staleTime: 0,
    queryFn: async () => {
      const dayStartIso = startOfDay(selectedDate!).toISOString();
      const dayEndIso = endOfDay(selectedDate!).toISOString();
      const [{ data: extraBlocks }, { data: extraSlots }] = await Promise.all([
        supabase
          .from("professional_blocked_times")
          .select("*")
          .eq("tenant_id", tenant!.id)
          .gte("ends_at", dayStartIso)
          .lte("starts_at", dayEndIso),
        supabase.rpc("get_public_booking_slots", {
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

  const availableProfessionals = useMemo(() => {
    let list = professionalsList.filter((p: any) => p.status === 'active' || !p.status);

    if (selectedService && storeData?.professionalServices) {
      const allowedProIds = storeData.professionalServices
        .filter((ps: any) => ps.service_id === selectedService.id)
        .map((ps: any) => ps.professional_id);

      const proIdsWithAnyMapping = [...new Set(storeData.professionalServices.map((ps: any) => ps.professional_id))];

      list = list.filter((p: any) => {
        if (!proIdsWithAnyMapping.includes(p.id)) return true; // Fallback: no mapped services, assume they do all
        return allowedProIds.includes(p.id);
      });
    }

    if (bookingMode === 'home') {
      list = list.filter((p: any) => {
        if (!p.offers_home_service) return false;
        if ((homeLocationData?.distanceKm ?? null) == null) return true;

        const proRadius = Number(p.max_home_distance_km) || 0;
        return homeLocationData!.distanceKm! <= (proRadius + 2.5); // Add 2.5km tolerance to match backend
      });
    }

    return list;
  }, [professionalsList, selectedService, storeData?.professionalServices, bookingMode, (homeLocationData?.distanceKm ?? null)]);

  const availableSlots: Slot[] = useMemo(() => {
    if (!selectedDate || !selectedService) return [];
    if (!isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) return [];

    const mergedBlocked = farFutureDayData?.blockedTimes?.length
      ? [...(storeData?.professionalBlockedTimes || []), ...farFutureDayData.blockedTimes]
      : storeData?.professionalBlockedTimes || [];

    const mergedBookings = farFutureDayData?.bookings?.length
      ? [...(storeData?.bookings || []), ...farFutureDayData.bookings]
      : storeData?.bookings || [];

    return generateAvailableSlots(
      selectedDate,
      selectedService,
      selectedPro === "any" ? "any" : selectedPro?.id ?? "any",
      availableProfessionals,
      rawServicesList,
      businessHoursList,
      storeData?.professionalWorkingHours || [],
      mergedBlocked,
      mergedBookings,
      storeData?.professionalServices || [],
      selectedServicesList,
      bookingMode,
      (homeLocationData?.distanceKm ?? null),
      settings?.home_service_radius_km,
      storeData?.specialBusinessHours || []
    );
  }, [
    selectedDate,
    selectedService,
    selectedServicesList,
    selectedPro,
    availableProfessionals,
    rawServicesList,
    businessHoursList,
    storeData,
    bookingMode,
    (homeLocationData?.distanceKm ?? null),
    settings?.home_service_radius_km,
    maxAdvanceDays,
    farFutureDayData,
  ]);

  const sequentialSchedule = useMemo(() => {
    if (!selectedDate || !selectedTime || selectedServicesList.length === 0) return null;
    return buildSequentialServiceSchedule(selectedDate, selectedTime, selectedServicesList);
  }, [selectedDate, selectedTime, selectedServicesList]);

  const currentMultiServiceValidation = useMemo(() => {
    if (!selectedDate || !selectedTime || selectedServicesList.length === 0) return null;
    const mergedBlocked = farFutureDayData?.blockedTimes?.length
      ? [...(storeData?.professionalBlockedTimes || []), ...farFutureDayData.blockedTimes]
      : storeData?.professionalBlockedTimes || [];
    const mergedBookings = farFutureDayData?.bookings?.length
      ? [...(storeData?.bookings || []), ...farFutureDayData.bookings]
      : storeData?.bookings || [];

    return validateMultiServiceSequenceAtTime({
      date: selectedDate,
      startTime: selectedTime,
      services: selectedServicesList,
      professionalId: selectedPro === "any" ? "any" : selectedPro?.id ?? "any",
      professionals: professionalsList.filter((p: any) => p.status === "active" || !p.status),
      allServices: rawServicesList,
      businessHours: businessHoursList,
      proWorkingHours: storeData?.professionalWorkingHours || [],
      blockedTimes: mergedBlocked,
      existingBookings: mergedBookings,
      proServices: storeData?.professionalServices || [],
      serviceLocation: bookingMode,
      clientDistanceKm: homeLocationData?.distanceKm ?? null,
      salonHomeRadiusKm: settings?.home_service_radius_km ?? 10,
      specialBusinessHours: storeData?.specialBusinessHours || [],
    });
  }, [
    selectedDate,
    selectedTime,
    selectedServicesList,
    selectedPro,
    professionalsList,
    rawServicesList,
    businessHoursList,
    storeData,
    bookingMode,
    homeLocationData?.distanceKm,
    settings?.home_service_radius_km,
    farFutureDayData,
  ]);

  const totalExtraCatalogCount = useMemo(() => {
    if (!allowMultipleServices || !selectedService) return 0;
    return rawServicesList.filter((s: any) => {
      if (!s || s.active === false) return false;
      if (s.id === selectedService.id) return false;
      if (bookingMode === "home" && s.service_mode === "instore") return false;
      return true;
    }).length;
  }, [allowMultipleServices, selectedService, rawServicesList, bookingMode]);

  const candidateAdditionalServices = useMemo(() => {
    if (!allowMultipleServices || !selectedService || !selectedDate || !selectedTime) return [];
    const addedIds = new Set(additionalServices.map((s: any) => s.id));
    const mergedBlocked = farFutureDayData?.blockedTimes?.length
      ? [...(storeData?.professionalBlockedTimes || []), ...farFutureDayData.blockedTimes]
      : storeData?.professionalBlockedTimes || [];
    const mergedBookings = farFutureDayData?.bookings?.length
      ? [...(storeData?.bookings || []), ...farFutureDayData.bookings]
      : storeData?.bookings || [];
    const activePros = professionalsList.filter((p: any) => p.status === "active" || !p.status);
    const searchLower = addServiceSearch.trim().toLowerCase();

    return rawServicesList
      .filter((s: any) => {
        if (!s || s.active === false) return false;
        if (s.id === selectedService.id) return false;
        if (bookingMode === "home" && s.service_mode === "instore") return false;
        if (searchLower && !String(s.name || "").toLowerCase().includes(searchLower)) return false;
        return true;
      })
      .map((candidate: any) => {
        const isAdded = addedIds.has(candidate.id);
        const validation = isAdded
          ? { valid: true, eligibleProIds: [] as string[] }
          : validateMultiServiceSequenceAtTime({
            date: selectedDate,
            startTime: selectedTime,
            services: [...selectedServicesList, candidate],
            professionalId: selectedPro === "any" ? "any" : selectedPro?.id ?? "any",
            professionals: activePros,
            allServices: rawServicesList,
            businessHours: businessHoursList,
            proWorkingHours: storeData?.professionalWorkingHours || [],
            blockedTimes: mergedBlocked,
            existingBookings: mergedBookings,
            proServices: storeData?.professionalServices || [],
            serviceLocation: bookingMode,
            clientDistanceKm: homeLocationData?.distanceKm ?? null,
            salonHomeRadiusKm: settings?.home_service_radius_km ?? 10,
            specialBusinessHours: storeData?.specialBusinessHours || [],
          });
        return { service: candidate, isAdded, validation };
      })
      .sort((a, b) => Number(b.isAdded || b.validation.valid) - Number(a.isAdded || a.validation.valid));
  }, [
    allowMultipleServices,
    selectedService,
    selectedDate,
    selectedTime,
    additionalServices,
    selectedServicesList,
    rawServicesList,
    addServiceSearch,
    bookingMode,
    selectedPro,
    professionalsList,
    businessHoursList,
    storeData,
    homeLocationData?.distanceKm,
    settings?.home_service_radius_km,
    farFutureDayData,
  ]);

  // Reinicia chave de idempotência sempre que o cliente alterar qualquer escolha do agendamento
  useEffect(() => {
    bookingAttemptKeyRef.current = "";
  }, [
    selectedService?.id,
    additionalServices,
    selectedPro,
    selectedDate,
    selectedTime,
    paymentScope,
    paymentMethod,
  ]);

  const handleTryAddAdditionalService = (candidate: any, validation: { valid: boolean; message?: string }) => {
    setErrorMsg("");
    if (additionalServices.length >= 5) {
      setAddServiceFeedback("Você atingiu o limite de 5 serviços extras neste agendamento.");
      return;
    }
    if (!validation.valid) {
      setAddServiceFeedback(
        validation.message ||
        "Essa combinação ultrapassa o horário de atendimento. Escolha outro horário ou remova o serviço adicional."
      );
      return;
    }
    setAdditionalServices((prev) => [...prev, candidate]);
    setAddServiceFeedback(null);
  };

  const handleRemoveAdditionalService = (serviceIdToRemove: string) => {
    setAdditionalServices((prev) => prev.filter((s: any) => s.id !== serviceIdToRemove));
    setAddServiceFeedback(null);
    setErrorMsg("");
  };

  // Se uma atualização em tempo real do salão (horário especial ou bloqueio) fechar o dia selecionado
  // ou ocupar o horário selecionado enquanto o cliente ainda está na Etapa 3 (antes do checkout/pagamento),
  // limpa a seleção obsoleta sem jamais interromper o modal PIX ou a tela de confirmação.
  useEffect(() => {
    if (!selectedDate || step > 3 || isProcessing) return;
    const selectedKey = format(selectedDate, "yyyy-MM-dd");
    const dayEntry = availableDays.find((d) => format(d.date, "yyyy-MM-dd") === selectedKey);
    if (dayEntry && !dayEntry.isOpen) {
      setSelectedDate(null);
      setSelectedTime(null);
      return;
    }
    if (selectedTime && availableSlots.length > 0) {
      const slotEntry = availableSlots.find((s) => s.time === selectedTime);
      if (!slotEntry || !slotEntry.available) {
        setSelectedTime(null);
      }
    }
  }, [selectedDate, selectedTime, availableDays, availableSlots, step, isProcessing]);

  const isAppleDevice = useMemo(() => {
    if (typeof navigator === "undefined") return false;
    return /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent);
  }, []);

  const destinationTarget = useMemo(() => {
    if (settings?.latitude && settings?.longitude) {
      return `${settings.latitude},${settings.longitude}`;
    }
    if (settings?.map_link && settings.map_link.trim()) {
      const rawLink = settings.map_link.trim();
      const coordMatch =
        rawLink.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
        rawLink.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
        rawLink.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (coordMatch) return `${coordMatch[1]},${coordMatch[2]}`;
      const qMatch = rawLink.match(/[?&]q=([^&]+)/);
      if (qMatch) return qMatch[1];
      const placeMatch = rawLink.match(/\/place\/([^/@?]+)/);
      if (placeMatch) return placeMatch[1];
    }
    if (storeAddress && storeAddress.trim()) {
      return encodeURIComponent(storeAddress.trim());
    }
    return `${storeCoords.lat},${storeCoords.lng}`;
  }, [settings?.latitude, settings?.longitude, settings?.map_link, storeAddress, storeCoords]);

  const mapPreviewUrl = useMemo(() => {
    if (settings?.map_link && settings.map_link.includes("<iframe")) {
      const match = settings.map_link.match(/src="([^"]+)"/);
      if (match) return match[1];
    }
    if (
      settings?.map_link &&
      (settings.map_link.includes("output=embed") ||
        settings.map_link.includes("google.com/maps/embed"))
    ) {
      return settings.map_link;
    }
    return `https://maps.google.com/maps?q=${destinationTarget}&t=&z=17&ie=UTF8&iwloc=&output=embed`;
  }, [settings?.map_link, destinationTarget]);

  const mapModalUrl = useMemo(() => {
    if (userPos) {
      return `https://maps.google.com/maps?saddr=${userPos.lat},${userPos.lng}&daddr=${destinationTarget}&t=&z=${mapZoom}&output=embed`;
    }
    if (settings?.map_link && settings.map_link.includes("<iframe")) {
      const match = settings.map_link.match(/src="([^"]+)"/);
      if (match) return match[1];
    }
    if (
      settings?.map_link &&
      (settings.map_link.includes("output=embed") ||
        settings.map_link.includes("google.com/maps/embed"))
    ) {
      return settings.map_link;
    }
    return `https://maps.google.com/maps?q=${destinationTarget}&t=&z=${mapZoom}&ie=UTF8&iwloc=&output=embed`;
  }, [userPos, destinationTarget, mapZoom, settings?.map_link]);

  const directionsUrl = useMemo(() => {
    if (isAppleDevice) {
      if (userPos) {
        return `https://maps.apple.com/?saddr=${userPos.lat},${userPos.lng}&daddr=${destinationTarget}&dirflg=d`;
      }
      return `https://maps.apple.com/?daddr=${destinationTarget}&dirflg=d`;
    }
    if (userPos) {
      return `https://www.google.com/maps/dir/?api=1&origin=${userPos.lat},${userPos.lng}&destination=${destinationTarget}`;
    }
    if (
      settings?.map_link &&
      settings.map_link.trim().startsWith("http") &&
      !settings.map_link.includes("<iframe")
    ) {
      return settings.map_link.trim();
    }
    return `https://www.google.com/maps/dir/?api=1&destination=${destinationTarget}`;
  }, [isAppleDevice, userPos, destinationTarget, settings?.map_link]);

  const whatsappUrl = useMemo(() => {
    if (!bookingCode || !selectedService || !selectedDate || !selectedTime) return "#";
    if (tenant?.isDemo) {
      const cleanOwnerPhone = onlyDigits(storePhone);
      const dayFormatted = selectedDate ? format(selectedDate, "dd 'de' MMMM", { locale: ptBR }) : "";
      const text = `Novo agendamento! ${customerName.trim()} marcou ${selectedService.name} com ${proName} em ${dayFormatted} às ${selectedTime}. Era isso que eu queria te mostrar: seus clientes marcando sozinhos 😉`;
      return `https://wa.me/${cleanOwnerPhone}?text=${encodeURIComponent(text)}`;
    }
    const portalUrl = typeof window !== 'undefined' && slug
      ? `${window.location.origin}${getTenantPortalUrl(slug, tenant?.isDemo)}${bookingCode ? `?order=${bookingCode}` : ''}`
      : `https://raffros.com/${slug}/portal`;

    const lines = [
      `*NOVA RESERVA — ${storeName}*`,
      `*Código:* #${bookingCode}`,
      `*Cliente:* ${customerName}`,
      `*Serviço${selectedServicesList.length > 1 ? "s" : ""}:* ${allServicesLabel || selectedService.name} (${formatDuration(totalDurationMinutes)})`,
      `*Profissional:* ${proName}`,
      `*Data/Hora:* ${format(selectedDate, "dd 'de' MMMM", { locale: ptBR })} às ${selectedTime}${sequentialSchedule ? ` (até ${sequentialSchedule.endTime})` : ""}`,
      `*Valor:* ${money(total)}`,
      paymentScope === "partial" ? `*Entrada paga:* ${money(amountPaid)}` : "",
      storeAddress ? `*Local:* ${storeAddress}` : "",
      customerNotes ? `*Obs:* ${customerNotes}` : "",
      `\nAcompanhe seu agendamento aqui: ${portalUrl}`,
    ].filter(Boolean);
    return `https://wa.me/${onlyDigits(storePhone)}?text=${encodeURIComponent(lines.join("\n"))}`;
  }, [
    bookingCode,
    selectedService,
    selectedServicesList.length,
    allServicesLabel,
    totalDurationMinutes,
    sequentialSchedule,
    selectedDate,
    selectedTime,
    customerName,
    proName,
    total,
    amountPaid,
    paymentScope,
    storeName,
    storeAddress,
    customerNotes,
    storePhone,
    slug,
    tenant?.isDemo,
  ]);

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleBack = () => {
    setErrorMsg("");
    if (tenant?.id && !tenant?.isDemo) {
      trackEvent("click_step_back", {
        eventType: "click",
        source: "portal",
        tenantId: tenant.id,
        stepName: getStepKey(step),
        elementId: "btn_voltar",
        metadata: { label: "Botão Voltar Etapa", from_step: step },
      });
    }
    if (step === 1 && bookingMode === 'home' && !isHomeLocationValidated) {
      setBookingMode('instore');
      setSelectedService(null);
    } else if (step > 1) {
      setStep(step - 1);
    }
  };

  const handleConfirm = async () => {
    if (!tenant || !selectedService || !selectedDate || !selectedTime) return;

    if (!isDateWithinBookingHorizon(selectedDate, maxAdvanceDays)) {
      setErrorMsg("A data selecionada está fora da antecedência máxima permitida pelo estabelecimento.");
      return;
    }

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const phoneCheck = phoneFormat.validateWithDetail(customerPhone);
    let hasValidationError = false;

    if (!cleanPhone) {
      setPhoneFieldError("Digite seu telefone com DDD. Exemplo: (27) 99999-9999");
      hasValidationError = true;
    } else if (!phoneCheck.valid) {
      setPhoneFieldError(phoneCheck.error || "Digite um telefone válido com DDD. Ex: (27) 99999-9999");
      hasValidationError = true;
    } else {
      setPhoneFieldError("");
    }

    if (!cleanName) {
      setNameFieldError("Digite seu nome completo para continuar");
      hasValidationError = true;
    } else {
      setNameFieldError("");
    }

    if (hasValidationError) {
      inputsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => {
        if (!cleanPhone || !phoneCheck.valid) {
          phoneInputRef.current?.focus();
        } else if (!cleanName) {
          nameInputRef.current?.focus();
        }
      }, 320);
      return;
    }

    setIsProcessing(true);
    setErrorMsg("");

    try {
      localStorage.setItem(
        "raffros_client_contact_v1",
        JSON.stringify({ name: cleanName, phone: cleanPhone })
      );
    } catch { }

    if (tenant?.id && !tenant?.isDemo) {
      trackEvent("customer_data_submitted", {
        eventType: "click",
        source: "portal",
        tenantId: tenant.id,
        stepName: "checkout_step",
        elementId: "btn_confirm_booking",
        metadata: {
          label: "Dados preenchidos / Confirmar Agendamento",
          payment_scope: paymentScope,
        },
      });
    }

    try {
      // Revalida a sequência completa antes de enviar ao backend (sem descartar dados do cliente)
      if (additionalServices.length > 0 && currentMultiServiceValidation && !currentMultiServiceValidation.valid) {
        setErrorMsg(
          currentMultiServiceValidation.message ||
          "Essa combinação ultrapassa o horário de atendimento. Escolha outro horário ou remova o serviço adicional."
        );
        setIsProcessing(false);
        return;
      }

      let proId = selectedPro === "any" ? null : selectedPro?.id;
      if (selectedPro === "any") {
        if (currentMultiServiceValidation?.eligibleProIds?.length) {
          proId = currentMultiServiceValidation.eligibleProIds[0];
        } else {
          const slot = availableSlots.find((s) => s.time === selectedTime);
          if (slot?.availableProIds?.length) {
            proId = slot.availableProIds[Math.floor(Math.random() * slot.availableProIds.length)];
          } else {
            proId = professionalsList[0]?.id || null;
          }
        }
      }

      if (tenant?.isDemo) {
        // Fluxo de Demonstração Interativa (sem chamar edge functions de produção ou stripe)
        const randomOrder = 'DEMO-' + Math.floor(1000 + Math.random() * 9000);
        const dayFormatted = format(selectedDate, "dd 'de' MMMM", { locale: ptBR });
        const cleanClientPhone = onlyDigits(customerPhone);

        const newDemoBooking = {
          id: 'demo_bk_' + Math.random().toString(36).substring(2, 9),
          order_number: randomOrder,
          customer_name: customerName.trim(),
          customer_phone: cleanClientPhone,
          service_id: selectedService.id,
          service_name: selectedService.name,
          service_price: selectedService.price,
          service_duration: selectedService.duration_minutes,
          professional_id: proId,
          professional_name: proName,
          date: format(selectedDate, "yyyy-MM-dd"),
          date_formatted: dayFormatted,
          time: selectedTime,
          status: 'confirmed',
          created_at: new Date().toISOString(),
        };

        const stored = JSON.parse(localStorage.getItem(`demo_${tenant.slug}_bookings`) || '[]');
        localStorage.setItem(`demo_${tenant.slug}_bookings`, JSON.stringify([newDemoBooking, ...stored]));
        localStorage.setItem(`demo_${tenant.slug}_phone`, cleanClientPhone);

        const cleanOwnerPhone = onlyDigits(storePhone);
        const messageText = `Novo agendamento! ${customerName.trim()} marcou ${selectedService.name} com ${proName} em ${dayFormatted} às ${selectedTime}. Era isso que eu queria te mostrar: seus clientes marcando sozinhos 😉`;
        window.open(`https://wa.me/${cleanOwnerPhone}?text=${encodeURIComponent(messageText)}`, '_blank');

        setBookingCode(randomOrder);
        setStep(5);
        setIsProcessing(false);
        return;
      }

      if (bookingMode === 'home' && (!proId || selectedPro === 'any')) {
        setErrorMsg("Para atendimento a domicílio, escolha um profissional específico.");
        setIsProcessing(false);
        return;
      }

      const pad = (n: number) => String(n).padStart(2, "0");
      const tzOffsetMin = -new Date().getTimezoneOffset();
      const tzSign = tzOffsetMin >= 0 ? "+" : "-";
      const tzAbs = Math.abs(tzOffsetMin);
      const tzStr = `${tzSign}${pad(Math.floor(tzAbs / 60))}:${pad(tzAbs % 60)}`;
      const scheduledAt = `${format(selectedDate, "yyyy-MM-dd")}T${selectedTime}:00${tzStr}`;

      if (!bookingAttemptKeyRef.current) {
        bookingAttemptKeyRef.current =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      }

      const payload = {
        tenant_id: tenant.id,
        service_id: selectedService.id,
        additional_service_ids: additionalServices.map((s: any) => s.id),
        professional_id: proId,
        customer: {
          name: customerName.trim(),
          phone: phoneFormat.getDigits(customerPhone),
          email: customerEmail,
        },
        scheduled_at: scheduledAt,
        booking_mode: bookingMode,
        payment_scope: paymentScope,
        payment_method: paymentScope === "local" ? "cash" : paymentMethod,
        client_address: bookingMode === 'home' ? (homeLocationData?.address ?? "") : null,
        client_lat: bookingMode === 'home' && homeLocationData ? homeLocationData?.lat : null,
        client_lng: bookingMode === 'home' && homeLocationData ? homeLocationData?.lng : null,
        customer_notes: customerNotes,
        idempotency_key: bookingAttemptKeyRef.current,
      };

      if (paymentScope !== "local" && stripePaymentRef.current) {
        const returnSuccessUrl = getTenantSuccessUrl(slug ?? "", tenant?.isDemo, true);
        const paymentResult = await stripePaymentRef.current.submitAndConfirm({
          returnUrl: returnSuccessUrl,
          customerName,
          customerPhone,
          customerEmail,
          createIntent: async (methodType) => {
            const { data: fnRes, error: fnErr } = await supabase.functions.invoke("create-public-booking", {
              body: {
                ...payload,
                payment_method: methodType,
              },
            });
            if (fnErr) {
              throw new Error(fnErr.message || "Erro ao registrar agendamento.");
            }
            if (fnRes?.error) {
              throw new Error(fnRes.error);
            }
            const createdBooking = fnRes?.booking;
            if (!createdBooking) {
              throw new Error("Erro ao criar reserva para pagamento.");
            }

            const { data: piData, error: piErr } = await supabase.functions.invoke("create-payment-intent", {
              body: {
                action: "create",
                bookingId: createdBooking.id,
                tenantId: tenant.id,
                paymentMethodType: methodType,
                customerName,
                customerEmail,
                customerPhone,
                returnUrl: returnSuccessUrl,
              },
            });

            if (piErr || piData?.error || (!piData?.clientSecret && !piData?.checkoutUrl)) {
              await supabase.functions
                .invoke("create-payment-intent", {
                  body: { action: "abort_booking", bookingId: createdBooking.id },
                })
                .catch(() => { });
              throw new Error(
                piData?.error ||
                piErr?.message ||
                "Não foi possível iniciar o pagamento online no Mercado Pago. Tente novamente ou escolha 'No local'."
              );
            }

            if (piData.checkoutUrl) {
              try {
                sessionStorage.setItem(
                  "raffros_pending_mp_checkout_v1",
                  JSON.stringify({
                    slug: slug ?? "",
                    tenantId: tenant.id,
                    bookingId: createdBooking.id,
                    orderNumber: createdBooking.order_number,
                    paymentIntentId: piData.paymentIntentId || piData.preferenceId || "",
                    serviceId: selectedService.id,
                    additionalServiceIds: additionalServices.map((s: any) => s.id),
                    proId: selectedPro === "any" ? "any" : selectedPro?.id || "any",
                    dateIso: format(selectedDate, "yyyy-MM-dd"),
                    time: selectedTime,
                    customerName: customerName.trim(),
                    customerPhone,
                    customerEmail,
                    customerNotes,
                    bookingMode,
                    homeLocationData,
                    paymentScope,
                    paymentMethod: methodType,
                    timestamp: Date.now(),
                  })
                );
              } catch { }
            }

            return {
              clientSecret: piData.clientSecret || piData.preferenceId || "",
              paymentIntentId: piData.paymentIntentId || piData.preferenceId || "",
              bookingId: createdBooking.id,
              orderNumber: createdBooking.order_number,
              pixQrData: piData.pixQrData || null,
              checkoutUrl: piData.checkoutUrl || null,
            };
          },
        });

        if (paymentResult.status === "cancelled_modal") {
          bookingAttemptKeyRef.current = "";
          if (slug) {
            queryClient.invalidateQueries({ queryKey: PUBLIC_STORE_QUERY_KEY(slug) });
          }
          setErrorMsg(
            "O pagamento PIX não foi concluído. Nenhuma cobrança foi realizada — você pode tentar novamente ou escolher outra forma de pagamento."
          );
          return;
        }

        if (paymentResult.status === "redirecting") {
          return;
        }

        try {
          sessionStorage.removeItem("raffros_pending_mp_checkout_v1");
        } catch { }

        if (slug) {
          queryClient.invalidateQueries({ queryKey: PUBLIC_STORE_QUERY_KEY(slug) });
        }

        completedBookingRef.current = true;
        if (tenant?.id && !tenant?.isDemo) {
          trackEvent("booking_completed", {
            eventType: "conversion",
            source: "portal",
            tenantId: tenant.id,
            bookingId: paymentResult.bookingId,
            stepName: "completed",
            durationMs: portalDwellRef.current.getActiveDurationMs(),
            elementId: "booking_completed_online",
            metadata: {
              label: "Agendamento Concluído (Pagamento Online)",
              service_name: selectedService?.name,
              payment_scope: paymentScope,
            },
          });
        }

        setBookingCode(paymentResult.orderNumber);
        setStep(5);
        return;
      }

      const { data: functionResponse, error: functionError } = await supabase.functions.invoke("create-public-booking", {
        body: payload
      });

      if (functionError) {
        throw new Error(functionError.message || "Erro ao agendar.");
      }

      if (functionResponse?.error) {
        throw new Error(functionResponse.error);
      }

      const newBooking = functionResponse?.booking;
      if (!newBooking) throw new Error("Erro desconhecido ao criar agendamento.");

      if (paymentScope !== "local") {
        const returnSuccessUrl = getTenantSuccessUrl(slug ?? "", tenant?.isDemo, true);
        const { data: checkoutData, error: cErr2 } = await supabase.functions.invoke(
          "create-booking-checkout",
          {
            body: { bookingId: newBooking.id, returnUrl: returnSuccessUrl },
          }
        );
        if (cErr2 || checkoutData?.error || !checkoutData?.url) {
          await supabase.functions
            .invoke("create-payment-intent", {
              body: { action: "abort_booking", bookingId: newBooking.id },
            })
            .catch(() => { });

          if (cErr2) {
            let errDetail = cErr2.message;
            try {
              if ((cErr2 as any).context && typeof (cErr2 as any).context.json === "function") {
                const body = await (cErr2 as any).context.json();
                if (body?.error) errDetail = body.error;
              }
            } catch (_) { }
            throw new Error(errDetail || "Não foi possível iniciar o pagamento online. Por favor, tente novamente ou escolha 'Pagar no local'.");
          }
          if (checkoutData?.error) {
            throw new Error(checkoutData.error);
          }
          throw new Error("Sessão de pagamento indisponível no momento. Por favor, escolha 'Pagar no local'.");
        }
        window.location.href = checkoutData.url;
        return;
      }

      if (slug) {
        queryClient.invalidateQueries({ queryKey: PUBLIC_STORE_QUERY_KEY(slug) });
      }

      completedBookingRef.current = true;
      if (tenant?.id && !tenant?.isDemo) {
        trackEvent("booking_completed", {
          eventType: "conversion",
          source: "portal",
          tenantId: tenant.id,
          bookingId: newBooking.id,
          stepName: "completed",
          durationMs: portalDwellRef.current.getActiveDurationMs(),
          elementId: "booking_completed_local",
          metadata: {
            label: "Agendamento Concluído (Pagar no Local)",
            service_name: selectedService?.name,
            payment_scope: paymentScope,
          },
        });
      }

      setBookingCode(newBooking.order_number);
      // audio removed as requested
      setStep(5);
    } catch (err: any) {
      bookingAttemptKeyRef.current = "";
      const rawMsg = err?.message || "Erro ao registrar agendamento. Tente novamente.";
      const isNet =
        rawMsg.toLowerCase().includes("failed to fetch") ||
        rawMsg.toLowerCase().includes("load failed") ||
        rawMsg.toLowerCase().includes("networkerror") ||
        rawMsg.toLowerCase().includes("failed to send a request");
      setErrorMsg(
        isNet
          ? "Conexão instável no momento. Por favor, toque em confirmar novamente para concluir seu agendamento."
          : rawMsg
      );
    } finally {
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    const handlePageShow = () => setIsProcessing(false);
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const resetAll = () => {
    setBookingCode(null);
    setStep(1);
    setSelectedService(null);
    setAdditionalServices([]);
    setShowAddServicePicker(false);
    setAddServiceFeedback(null);
    setAddServiceSearch("");
    bookingAttemptKeyRef.current = "";
    setSelectedPro(null);
    setSelectedDate(null);
    setSelectedTime(null);
    setCustomerNotes("");
    setShowNotesInput(false);
    setPhoneFieldError("");
    setNameFieldError("");
    setErrorMsg("");
    setPaymentScope("partial");
    setPaymentMethod("pix");
  };

  // ── Loading (Dynamic Salon Accent) ──────────────────────────
  if (loading) {
    return (
      <PortalLoadingScreen
        portalTheme={portalTheme}
        message="Preparando serviços, equipe e horários disponíveis…"
        badgeText="Agendamento Inteligente"
      />
    );
  }

  const isTenantInactive =
    !tenant ||
    Boolean(tenant.deleted_at) ||
    ["blocked", "suspended", "deleted", "canceled"].includes(tenant.status) ||
    (tenant.status !== "active" && tenant.status !== "trial");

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
          Esta página de agendamento não está acessível no momento. O estabelecimento pode estar em manutenção ou temporariamente desativado.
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
          Agendamento Seguro
        </div>
      </div>
    );
  }

  const handleOpenSheet = () => {
    setShowInfoSheet(true);
    setHasOpenedSheet(true);
    if (geoStatus === "idle") requestLocation();
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <>
      <div
        data-theme-mode={isDark ? "dark" : "light"}
        className="min-h-screen selection:bg-amber-500/20 selection:text-amber-300 transition-colors duration-300"
        style={{
          background: canvasBg,
          color: theme.textPrimary,
          fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif",
          paddingTop: "var(--app-safe-top, env(safe-area-inset-top, 0px))",
        }}
      >
        {/* MAP MODAL */}
        <AnimatePresence>
          {showModeSelectionFor && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 backdrop-blur-md"
                style={{ background: modalScrimBg }}
                onClick={() => setShowModeSelectionFor(null)}
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="relative w-full max-w-sm overflow-hidden rounded-[30px]"
                style={glassSheetStyle}
              >
                <div className="p-6">
                  <div className="flex justify-between items-center mb-5">
                    <h3 className="text-xl font-bold" style={{ color: theme.textPrimary }}>
                      Onde será o atendimento?
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowModeSelectionFor(null)}
                      aria-label="Fechar"
                      className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                      style={{ color: theme.textSecondary }}
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <p className="text-sm mb-6" style={{ color: theme.textSecondary }}>
                    O serviço <strong>{showModeSelectionFor.name}</strong> pode ser realizado tanto no estabelecimento quanto a domicílio.
                  </p>
                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => {
                        setBookingMode('instore');
                        setSelectedService(showModeSelectionFor);
                        setShowModeSelectionFor(null);
                        setStep(2);
                      }}
                      className="flex items-center gap-4 p-4 rounded-2xl border hover:border-transparent transition-all cursor-pointer"
                      style={{
                        borderColor: cardBorderColor,
                        background: isDark ? "rgba(255,255,255,0.05)" : "rgba(248, 250, 252, 0.72)",
                      }}
                    >
                      <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: `${accent}15`, color: accent }}>
                        <Store className="w-5 h-5" />
                      </div>
                      <div className="text-left">
                        <p className="font-bold text-sm" style={{ color: theme.textPrimary }}>No Estabelecimento</p>
                        <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>Ir até o salão</p>
                      </div>
                    </button>
                    <button
                      onClick={() => {
                        setBookingMode('home');
                        setSelectedService(showModeSelectionFor);
                        setShowModeSelectionFor(null);
                        // Don't advance to step 2; the wizard will appear.
                      }}
                      className="flex items-center gap-4 p-4 rounded-2xl border hover:border-transparent transition-all cursor-pointer"
                      style={{
                        borderColor: cardBorderColor,
                        background: isDark ? "rgba(255,255,255,0.05)" : "rgba(248, 250, 252, 0.72)",
                      }}
                    >
                      <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: `${accent}15`, color: accent }}>
                        <Home className="w-5 h-5" />
                      </div>
                      <div className="text-left">
                        <p className="font-bold text-sm" style={{ color: theme.textPrimary }}>A Domicílio</p>
                        <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>Receber no meu endereço</p>
                      </div>
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* SERVICE DETAILS MODAL (POPUP) */}
        <AnimatePresence>
          {inspectingService && (
            <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4">
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 backdrop-blur-md"
                style={{ background: modalScrimBg }}
                onClick={() => setInspectingService(null)}
              />

              {/* Modal Window */}
              <motion.div
                initial={{ opacity: 0, y: "100%", scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: "100%", scale: 0.98 }}
                transition={{ type: "spring", damping: 26, stiffness: 320 }}
                className="relative w-full max-w-lg rounded-t-[30px] sm:rounded-[30px] overflow-hidden flex flex-col max-h-[90vh] sm:max-h-[85vh]"
                style={glassSheetStyle}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Mobile drag handle */}
                <div className="w-12 h-1.5 rounded-full mx-auto mt-3 mb-1 sm:hidden shrink-0" style={{ background: isDark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.12)" }} />

                {/* Top Image or Header */}
                {inspectingService.photo_url ? (
                  <div className="relative w-full h-64 sm:h-80 overflow-hidden shrink-0 bg-neutral-900">
                    <img
                      src={inspectingService.photo_url}
                      alt={inspectingService.name}
                      className="w-full h-full object-cover object-center"
                    />
                    <div
                      className="absolute inset-0"
                      style={{
                        background: "linear-gradient(to top, rgba(0,0,0,0.7) 0%, transparent 60%)",
                      }}
                    />

                    {/* Close Button X (floating on image) */}
                    <button
                      type="button"
                      onClick={() => setInspectingService(null)}
                      className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full flex items-center justify-center bg-black/55 hover:bg-black/75 backdrop-blur-md text-white transition-colors cursor-pointer z-10"
                      aria-label="Fechar"
                    >
                      <X className="w-4 h-4" />
                    </button>

                    {/* Tags over image */}
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {inspectingService.category && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-white bg-black/60 backdrop-blur-md">
                            {inspectingService.category}
                          </span>
                        )}
                        {inspectingService.service_mode === 'home' && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white bg-black/60 backdrop-blur-md flex items-center gap-1">
                            <Home className="w-2.5 h-2.5" /> Domicílio
                          </span>
                        )}
                        {inspectingService.service_mode === 'both' && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white bg-black/60 backdrop-blur-md flex items-center gap-1">
                            <MapPin className="w-2.5 h-2.5" /> Local ou Domicílio
                          </span>
                        )}
                      </div>

                      {inspectingService.original_price && inspectingService.original_price > inspectingService.price && (
                        <span
                          className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold shadow-md"
                          style={{ background: accent, color: theme.btnPrimaryText }}
                        >
                          -{Math.round(((inspectingService.original_price - inspectingService.price) / inspectingService.original_price) * 100)}%
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div
                    className="relative p-5 pb-3 flex items-center justify-between border-b"
                    style={{ borderColor: cardBorderColor, background: `${accent}0a` }}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
                        style={{ background: `${accent}18`, color: accent }}
                      >
                        <Scissors className="w-5 h-5" />
                      </div>
                      <div>
                        {inspectingService.category && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold inline-block mb-0.5"
                            style={{ background: `${accent}15`, color: accent }}
                          >
                            {inspectingService.category}
                          </span>
                        )}
                        <span className="text-[11px] font-medium block" style={{ color: theme.textSecondary }}>
                          {inspectingService.service_mode === 'home'
                            ? 'Atendimento a Domicílio'
                            : inspectingService.service_mode === 'both'
                              ? 'Atendimento no Local ou Domicílio'
                              : 'Atendimento no Local'}
                        </span>
                      </div>
                    </div>

                    {/* Close Button X */}
                    <button
                      type="button"
                      onClick={() => setInspectingService(null)}
                      className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                      style={{ color: theme.textSecondary }}
                      aria-label="Fechar"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                )}

                {/* Content Body */}
                <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
                  {/* Title & Price Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3
                        className="text-xl sm:text-2xl font-bold leading-tight"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        {inspectingService.name}
                      </h3>
                      <div className="flex items-center gap-2 mt-1.5 text-xs font-semibold" style={{ color: theme.textMuted }}>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-500" />
                          {formatDuration(inspectingService.duration_minutes)}
                        </span>
                        <span>•</span>
                        <span className="capitalize">
                          {inspectingService.service_mode === 'home'
                            ? 'À Domicílio'
                            : inspectingService.service_mode === 'both'
                              ? 'Local ou Domicílio'
                              : 'No Estabelecimento'}
                        </span>
                      </div>
                    </div>

                    {/* Price */}
                    <div className="text-right shrink-0">
                      {inspectingService.original_price && inspectingService.original_price > inspectingService.price && (
                        <span className="text-xs line-through block" style={{ color: theme.textMuted }}>
                          {money(inspectingService.original_price)}
                        </span>
                      )}
                      <span
                        className="text-2xl font-black block tracking-tight"
                        style={{ color: accent, fontFamily: theme.fontSerif }}
                      >
                        {money(inspectingService.price)}
                      </span>
                    </div>
                  </div>

                  {/* Description Card */}
                  <div
                    className="rounded-2xl p-4 border"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.02)",
                      borderColor: cardBorderColor,
                    }}
                  >
                    <h4
                      className="text-[11px] font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5"
                      style={{ color: theme.textMuted }}
                    >
                      <Sparkles className="w-3.5 h-3.5" style={{ color: accent }} />
                      Descrição do Serviço
                    </h4>

                    <div
                      className="text-xs sm:text-sm leading-relaxed max-h-48 overflow-y-auto pr-1 whitespace-pre-line"
                      style={{ color: theme.textSecondary }}
                    >
                      {inspectingService.description && inspectingService.description.trim() ? (
                        inspectingService.description.trim()
                      ) : (
                        <span className="italic opacity-60">Nenhuma descrição detalhada informada para este serviço.</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer Buttons */}
                <div
                  className="p-4 sm:p-5 border-t flex items-center gap-3 shrink-0"
                  style={{
                    borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)",
                    background: isDark ? "rgba(255,255,255,0.03)" : "rgba(248, 250, 252, 0.55)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setInspectingService(null)}
                    className="px-4 py-3 rounded-2xl text-xs font-bold border transition-all hover:opacity-80 cursor-pointer"
                    style={{ borderColor: cardBorderColor, color: theme.textSecondary }}
                  >
                    Fechar
                  </button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      const s = inspectingService;
                      setInspectingService(null);
                      const mode = s.service_mode || 'instore';
                      if (mode === 'both') {
                        setShowModeSelectionFor(s);
                      } else if (mode === 'home') {
                        setBookingMode('home');
                        setSelectedService(s);
                      } else {
                        setBookingMode('instore');
                        setSelectedService(s);
                        setStep(2);
                      }
                    }}
                    className="flex-1 py-3.5 px-5 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                    style={{
                      background: theme.btnPrimaryBg || accent,
                      color: theme.btnPrimaryText,
                    }}
                  >
                    <span>Agendar este Serviço</span>
                    <ChevronRight className="w-4 h-4" />
                  </motion.button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showMapModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
              style={{ background: modalScrimBg, backdropFilter: "blur(12px)" }}
              onClick={() => setShowMapModal(false)}
            >
              <motion.div
                initial={{ scale: 0.96, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.96, opacity: 0, y: 12 }}
                transition={{ type: "spring", stiffness: 350, damping: 28 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-3xl rounded-[28px] overflow-hidden flex flex-col"
                style={glassSheetStyle}
              >
                {/* Modal Header */}
                <div
                  className="flex items-center justify-between px-6 py-4 border-b"
                  style={{ borderColor: cardBorderColor }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center border"
                      style={{
                        background: `${accent}15`,
                        borderColor: `${accent}30`,
                        color: accent,
                      }}
                    >
                      <Navigation className="w-4 h-4" />
                    </div>
                    <div>
                      <h3
                        className="font-bold text-sm leading-none"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        {storeName}
                      </h3>
                      <p
                        className="text-xs mt-1 truncate max-w-[240px] sm:max-w-md font-medium"
                        style={{ color: theme.textMuted }}
                      >
                        {storeAddress || "Localização do estabelecimento"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMapModal(false)}
                    aria-label="Fechar"
                    className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                    style={{ color: theme.textSecondary }}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Map Display */}
                <div className="relative h-72 sm:h-84 w-full bg-neutral-950">
                  <iframe
                    title="Rota e Localização"
                    src={mapModalUrl}
                    className="w-full h-full border-0"
                    loading="lazy"
                    allowFullScreen
                  />

                  {geoStatus === "loading" && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 backdrop-blur-md z-20 px-6 text-center"
                    >
                      <Loader2 className="w-6 h-6 animate-spin" style={{ color: accent }} />
                      <p className="text-xs font-semibold text-white">Traçando rota em tempo real...</p>
                    </motion.div>
                  )}

                  {/* Zoom Controls */}
                  <div className="absolute right-4 top-4 flex flex-col gap-1.5 z-10">
                    <button
                      onClick={() => setMapZoom((z) => Math.min(z + 1, 20))}
                      className="w-8 h-8 rounded-xl text-sm font-bold flex items-center justify-center border shadow-lg backdrop-blur-md transition-all active:scale-95 cursor-pointer"
                      style={{
                        background: cardBackground,
                        borderColor: cardBorderColor,
                        color: theme.textPrimary,
                      }}
                    >
                      +
                    </button>
                    <button
                      onClick={() => setMapZoom((z) => Math.max(z - 1, 10))}
                      className="w-8 h-8 rounded-xl text-sm font-bold flex items-center justify-center border shadow-lg backdrop-blur-md transition-all active:scale-95 cursor-pointer"
                      style={{
                        background: cardBackground,
                        borderColor: cardBorderColor,
                        color: theme.textPrimary,
                      }}
                    >
                      −
                    </button>
                  </div>
                </div>

                {/* Business Hours */}
                {displayBusinessHoursList.length > 0 && (
                  <div
                    className="px-6 py-4 border-t max-h-48 overflow-y-auto"
                    style={{
                      borderColor: cardBorderColor,
                      background: isDark ? "rgba(0,0,0,0.2)" : "#F8FAFC",
                    }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5" style={{ color: accent }} />
                        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.textPrimary }}>
                          Horários de Funcionamento
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {displayBusinessHoursList.map((h: any) => {
                        const isToday = h.weekday === todayWeekday;
                        return (
                          <div
                            key={h.weekday}
                            className="flex flex-col p-2.5 rounded-xl border transition-all"
                            style={{
                              borderColor: isToday ? `${accent}60` : cardBorderColor,
                              background: isToday ? `${accent}12` : "transparent",
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold" style={{ color: isToday ? accent : theme.textPrimary }}>
                                {WEEKDAYS_FULL[h.weekday]}
                              </span>
                              {isToday && (
                                <span
                                  className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded"
                                  style={{ background: accent, color: theme.btnPrimaryText }}
                                >
                                  Hoje
                                </span>
                              )}
                            </div>
                            <span
                              className="text-[11px] font-medium mt-1"
                              style={{ color: h.is_open ? theme.textPrimary : theme.textMuted }}
                            >
                              {h.is_open ? `${h.open_time.substring(0, 5)} – ${h.close_time.substring(0, 5)}` : "Fechado"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Modal Footer */}
                <div
                  className="px-6 py-4 flex items-center justify-between border-t"
                  style={{ borderColor: cardBorderColor }}
                >
                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all hover:scale-[1.01] active:scale-[0.99] shadow-md"
                    style={{ background: theme.btnPrimaryBg || accent, color: theme.btnPrimaryText }}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Como Chegar (Abrir no GPS)
                  </a>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── MOBILE INFO SHEET ── */}
        <AnimatePresence>
          {showInfoSheet && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-end lg:hidden"
              style={{ background: modalScrimBg, backdropFilter: "blur(10px)" }}
              onClick={() => setShowInfoSheet(false)}
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", damping: 28, stiffness: 280 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-t-[32px] overflow-hidden shadow-[0_-20px_50px_rgba(0,0,0,0.4)] backdrop-blur-3xl"
                style={{
                  ...glassSheetStyle,
                  maxHeight: "85vh",
                  overflowY: "auto",
                }}
              >
                {/* Drag Handle */}
                <div className="flex justify-center pt-3 pb-1">
                  <div
                    className="w-10 h-1 rounded-full"
                    style={{ background: isDark ? "rgba(255,255,255,0.2)" : "#CBD5E1" }}
                  />
                </div>

                <div className="flex items-center justify-between px-6 py-3 border-b" style={{ borderColor: cardBorderColor }}>
                  <div>
                    <h3 className="text-base font-bold" style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}>
                      {storeName}
                    </h3>
                    <p className="text-xs mt-0.5" style={{ color: theme.textMuted }}>
                      {storeAddress}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowInfoSheet(false)}
                    aria-label="Fechar"
                    className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                    style={{ color: theme.textSecondary }}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="px-6 py-5 space-y-5">
                  {hasLocationInfo && (
                    <div className="rounded-2xl overflow-hidden border relative" style={{ borderColor: cardBorderColor, height: 180 }}>
                      <iframe title="Mapa" src={mapPreviewUrl} className="w-full h-full border-0" loading="lazy" allowFullScreen />
                    </div>
                  )}

                  <a
                    href={directionsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl text-xs font-bold shadow-sm"
                    style={{ background: `${accent}18`, color: accent, border: `1px solid ${accent}40` }}
                  >
                    <Navigation className="w-3.5 h-3.5" /> Como chegar (Abrir no GPS)
                  </a>

                  {displayBusinessHoursList.length > 0 && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: theme.textMuted }}>
                        Horários
                      </p>
                      <div className="space-y-1.5">
                        {displayBusinessHoursList.map((h: any) => {
                          const isToday = h.weekday === todayWeekday;
                          return (
                            <div
                              key={h.weekday}
                              className="flex items-center justify-between py-1 text-xs"
                              style={{
                                color: isToday ? theme.textPrimary : theme.textMuted,
                                fontWeight: isToday ? 700 : 400,
                              }}
                            >
                              <span className="flex items-center gap-2">
                                {WEEKDAYS_FULL[h.weekday]}
                                {isToday && (
                                  <span
                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded"
                                    style={{ background: `${accent}20`, color: accent }}
                                  >
                                    Hoje
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-xs">
                                {h.is_open ? `${h.open_time.substring(0, 5)} – ${h.close_time.substring(0, 5)}` : "Fechado"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2.5 pt-2">
                    <a
                      href={`/${slug}/portal`}
                      className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl text-xs font-bold shadow-md"
                      style={{ background: theme.btnPrimaryBg || accent, color: theme.btnPrimaryText }}
                    >
                      <Calendar className="w-4 h-4" /> Agendamentos
                    </a>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── CORE LAYOUT: Split Sidebar & Wizard ── */}
        <div className="flex flex-col lg:flex-row min-h-screen w-full max-w-[100vw]">
          {/* ── LEFT SIDEBAR ── */}
          <aside
            className={`${step === 5 ? "hidden lg:flex" : "flex"} relative lg:w-[410px] xl:w-[440px] lg:h-screen lg:sticky lg:top-0 lg:self-start border-b lg:border-b-0 lg:border-r overflow-y-auto scrollbar-none flex-col shrink-0`}
            style={{
              background: sidebarBackground,
              borderColor: cardBorderColor,
              ...glassCardBackdrop,
              boxShadow: isDark
                ? "inset -1px 0 0 rgba(255,255,255,0.06)"
                : "inset -1px 0 0 rgba(255,255,255,0.85), 4px 0 24px -10px rgba(15,23,42,0.05)",
            }}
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
                  className="w-full h-full relative overflow-hidden"
                  style={{
                    background: `linear-gradient(135deg, ${accent} 0%, ${adjustColorBrightness(accent, -18)} 100%)`,
                  }}
                >
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: "radial-gradient(circle at 20% 20%, rgba(255,255,255,0.22) 0%, transparent 65%)",
                    }}
                  />
                  <div
                    className="absolute inset-0 pointer-events-none opacity-15"
                    style={{
                      backgroundImage: `radial-gradient(${theme.btnPrimaryText || '#fff'} 1px, transparent 1px)`,
                      backgroundSize: '16px 16px',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Profile & Info Content */}
            <div className="px-6 sm:px-8 relative z-10 flex flex-col items-center text-center -mt-16 sm:-mt-20 pb-8">
              {/* Avatar */}
              <a
                href={getTenantPublicUrl(slug || '', tenant?.isDemo)}
                className="relative mb-3.5 block cursor-pointer hover:scale-105 active:scale-95 transition-all duration-300"
                title="Página Inicial"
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
                        background: `linear-gradient(135deg, ${accent}, ${accent}dd)`,
                        color: theme.btnPrimaryText,
                      }}
                    >
                      {storeName.charAt(0)}
                    </div>
                  )}
                </div>
              </a>

              {/* Establishment Name */}
              <h1
                className="text-xl sm:text-2xl font-black tracking-tight"
                style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
              >
                {storeName}
              </h1>

              {/* Rating Pill */}
              <div
                className="inline-flex items-center gap-2 mt-2 px-3 py-1 rounded-full border text-xs font-semibold"
                style={{
                  background: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9",
                  borderColor: cardBorderColor,
                  color: isDark ? "#FFFFFF" : "#334155",
                }}
              >
                <span className="flex items-center gap-1 font-bold" style={{ color: accent }}>
                  <Star className="w-3.5 h-3.5 fill-current" /> 5.0
                </span>
                <span className="opacity-40">•</span>
                <span className="capitalize" style={{ color: theme.textPrimary }}>
                  {tenant?.business_type === "barbearia"
                    ? "Barbearia"
                    : tenant?.business_type === "esmalteria"
                      ? "Esmalteria"
                      : "Salão de Beleza"}
                </span>
              </div>

              {/* Slogan & Descrição/Observação */}
              {(() => {
                const sloganText = (settings?.slogan?.trim()) || (settings?.custom_palette?.slogan?.trim()) || '';
                const rawShort = settings?.short_description?.trim() || '';
                const descText = (settings?.description?.trim()) || (settings?.custom_palette?.description?.trim()) || (rawShort !== sloganText ? rawShort : '');

                return (
                  <>
                    {sloganText && (
                      <p
                        className="mt-3.5 text-sm sm:text-base font-semibold max-w-[320px]"
                        style={{ color: theme.textPrimary }}
                      >
                        {sloganText}
                      </p>
                    )}
                    {descText && (
                      <p
                        className={`${sloganText ? 'mt-1.5' : 'mt-3.5'} text-xs sm:text-sm leading-relaxed max-w-[320px] font-medium`}
                        style={{ color: theme.textSecondary }}
                      >
                        {descText}
                      </p>
                    )}
                  </>
                );
              })()}

              {/* ───────────────── MOBILE ONLY: TOP ACTIONS (LIQUID GLASS) ───────────────── */}
              <div className="lg:hidden mt-5 w-full flex items-center justify-center gap-3">
                <a
                  href={getTenantPortalUrl(slug || '', tenant?.isDemo)}
                  className="flex items-center gap-2 py-2.5 px-5 rounded-full font-bold text-xs transition-all active:scale-95 border"
                  style={{
                    background: isDark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.72)",
                    borderColor: cardBorderColor,
                    ...glassCardBackdrop,
                    color: theme.textPrimary,
                    boxShadow: isDark
                      ? "inset 0 1px 0 rgba(255,255,255,0.12), 0 6px 18px -6px rgba(0,0,0,0.45)"
                      : "inset 0 1px 0 rgba(255,255,255,0.92), 0 6px 18px -6px rgba(15,23,42,0.08)",
                  }}
                >
                  <Calendar className="w-3.5 h-3.5" style={{ color: accent }} />
                  Agendamentos
                </a>
                <button
                  type="button"
                  onClick={() => setShowInfoModal(true)}
                  className="flex items-center gap-1.5 py-2.5 cursor-pointer px-4 rounded-full font-bold text-xs transition-all active:scale-95 border"
                  style={{
                    background: isDark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.72)",
                    borderColor: cardBorderColor,
                    ...glassCardBackdrop,
                    color: theme.textPrimary,
                    boxShadow: isDark
                      ? "inset 0 1px 0 rgba(255,255,255,0.12), 0 6px 18px -6px rgba(0,0,0,0.45)"
                      : "inset 0 1px 0 rgba(255,255,255,0.92), 0 6px 18px -6px rgba(15,23,42,0.08)",
                  }}
                >
                  <Plus className="w-4 h-4" style={{ color: accent }} />
                  Informações
                </button>
              </div>

              {/* Social Pill Buttons (Visible on Mobile & Desktop) */}
              {(storeInsta || storePhone) && (
                <div className="flex items-center justify-center gap-2.5 mt-4 sm:mt-5 w-full max-w-[320px]">
                  {storeInsta && (
                    <motion.a
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      href={`https://instagram.com/${storeInsta}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-full border transition-all cursor-pointer font-bold text-xs"
                      style={{
                        background: isDark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.70)",
                        borderColor: cardBorderColor,
                        ...glassCardBackdrop,
                        color: theme.textPrimary,
                        boxShadow: isDark
                          ? "inset 0 1px 0 rgba(255,255,255,0.10)"
                          : "inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 12px -4px rgba(15,23,42,0.06)",
                      }}
                    >
                      <InstagramIcon style={{ color: accent }} />
                      <span>Instagram</span>
                    </motion.a>
                  )}
                  {storePhone && (
                    <motion.a
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      href={`https://wa.me/${onlyDigits(storePhone)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-full border transition-all cursor-pointer font-bold text-xs"
                      style={{
                        background: isDark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.70)",
                        borderColor: cardBorderColor,
                        ...glassCardBackdrop,
                        color: theme.textPrimary,
                        boxShadow: isDark
                          ? "inset 0 1px 0 rgba(255,255,255,0.10)"
                          : "inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 12px -4px rgba(15,23,42,0.06)",
                      }}
                    >
                      <WhatsAppIcon style={{ color: accent }} />
                      <span>WhatsApp</span>
                    </motion.a>
                  )}
                </div>
              )}

              {/* Info Group */}
              <div
                className="hidden lg:flex w-full mt-6 flex-col rounded-[22px] overflow-hidden border text-left"
                style={{
                  background: isDark ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.68)",
                  borderColor: cardBorderColor,
                  ...glassCardBackdrop,
                  boxShadow: cardShadowStyle,
                }}
              >
                {hasLocationInfo && (
                  <button
                    onClick={() => {
                      setShowMapModal(true);
                      if (geoStatus === "idle") requestLocation();
                    }}
                    className="flex items-center justify-between p-3.5 transition-colors border-b group cursor-pointer w-full text-left"
                    style={{ borderColor: cardBorderColor }}
                  >
                    <div className="flex items-center gap-3 min-w-0 text-left">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: `${accent}15`, color: accent }}
                      >
                        <MapPin className="w-4 h-4" style={{ color: accent }} />
                      </div>
                      <div className="min-w-0 pr-2 text-left">
                        <p className="text-xs font-bold leading-none text-left" style={{ color: theme.textPrimary }}>
                          Local & Horários
                        </p>
                        <p className="text-[11px] truncate mt-1 text-left" style={{ color: theme.textMuted }}>
                          {storeAddress || "Ver no mapa"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className="w-4 h-4 shrink-0 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                      style={{ color: theme.textPrimary }}
                    />
                  </button>
                )}

                <a
                  href={getTenantPortalUrl(slug || '', tenant?.isDemo)}
                  className="flex items-center justify-between p-3.5 transition-colors group cursor-pointer w-full text-left"
                >
                  <div className="flex items-center gap-3 min-w-0 text-left">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: `${accent}15`, color: isDark ? accent : "#000000" }}
                    >
                      <Calendar className="w-4 h-4" style={{ color: accent }} />
                    </div>
                    <div className="min-w-0 pr-2 text-left">
                      <p className="text-xs font-bold leading-none text-left" style={{ color: theme.textPrimary }}>
                        Meus Agendamentos
                      </p>
                      <p className="text-[11px] truncate mt-1 text-left" style={{ color: theme.textMuted }}>
                        Acessar portal do cliente
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 shrink-0 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                    style={{ color: theme.textPrimary }}
                  />
                </a>
              </div>
            </div>
          </aside>

          {/* ── RIGHT MAIN WIZARD ── */}
          <main
            className="flex-1 flex flex-col min-h-0 relative"
            style={{
              background: canvasBg,
            }}
          >
            {/* Step Progress Top Bar (Liquid Glass) */}
            {step < 5 && (
              <div
                className="border-b sticky top-0 z-20 transition-colors"
                style={{
                  borderColor: cardBorderColor,
                  background: isDark
                    ? `color-mix(in srgb, ${theme.bg} 74%, transparent)`
                    : `color-mix(in srgb, ${theme.cardBg || "#FFFFFF"} 78%, transparent)`,
                  backdropFilter: isDark
                    ? "saturate(200%) blur(28px) brightness(1.08)"
                    : "saturate(190%) blur(26px) brightness(1.06)",
                  WebkitBackdropFilter: isDark
                    ? "saturate(200%) blur(28px) brightness(1.08)"
                    : "saturate(190%) blur(26px) brightness(1.06)",
                  boxShadow: isDark
                    ? "inset 0 -1px 0 rgba(255,255,255,0.08), 0 8px 24px -12px rgba(0,0,0,0.5)"
                    : "inset 0 1px 0 rgba(255,255,255,1), 0 6px 20px -12px rgba(15,23,42,0.07)",
                }}
              >
                <StepIndicator step={step} accent={accent} theme={theme} isDark={isDark} />
              </div>
            )}

            {/* Back Bar (Step 2, 3, 4 + Home Location Wizard) */}
            {((step > 1 && step < 5) || (step === 1 && bookingMode === 'home' && !isHomeLocationValidated)) && (
              <div
                className="flex items-center gap-3 px-5 lg:px-10 py-3.5 border-b"
                style={{
                  borderColor: cardBorderColor,
                  background: isDark
                    ? "rgba(255,255,255,0.02)"
                    : `color-mix(in srgb, ${theme.cardBg || "#FFFFFF"} 65%, transparent)`,
                  backdropFilter: "saturate(170%) blur(18px)",
                  WebkitBackdropFilter: "saturate(170%) blur(18px)",
                }}
              >
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={handleBack}
                  className="w-9 h-9 rounded-full flex items-center justify-center border hover:opacity-80 transition-opacity cursor-pointer shrink-0"
                  style={{
                    color: theme.textPrimary,
                    borderColor: cardBorderColor,
                    background: isDark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.78)",
                  }}
                >
                  <ChevronLeft className="w-5 h-5" />
                </motion.button>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accent }}>
                    {step === 1 && bookingMode === 'home' ? "Onde será o atendimento?" : ["", "Serviço", "Profissional", "Data & Horário", "Confirmar"][step]}
                  </p>
                  {step === 1 && bookingMode === 'home' && (
                    <p className="text-xs font-semibold" style={{ color: theme.textMuted }}>
                      Atendimento a Domicílio
                    </p>
                  )}
                  {step === 2 && selectedService && (
                    <p className="text-xs font-semibold" style={{ color: theme.textMuted }}>
                      {selectedService.name} · {money(selectedService.price)}
                    </p>
                  )}
                  {step === 3 && selectedPro && (
                    <p className="text-xs font-semibold" style={{ color: theme.textMuted }}>
                      {selectedService?.name} · {proName}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Error Banner */}
            <AnimatePresence>
              {errorMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mx-5 lg:mx-10 mt-4 px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-xs font-semibold"
                  style={{
                    background: "rgba(239,68,68,0.1)",
                    border: "1px solid rgba(239,68,68,0.25)",
                    color: "#f87171",
                  }}
                >
                  <span>{errorMsg}</span>
                  <button onClick={() => setErrorMsg("")} className="shrink-0 opacity-60 hover:opacity-100">
                    <X className="w-4 h-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Step Views */}
            <div className={`flex-1 overflow-y-auto ${step === 5 ? "flex flex-col justify-center min-h-[100dvh] lg:min-h-screen" : ""}`}>
              <AnimatePresence mode="wait">
                {/* ───────────────── STEP 1: SERVICES ───────────────── */}
                {step === 1 && (
                  <motion.div
                    key="s1"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="px-5 lg:px-10 py-6 sm:py-8 pb-32 lg:pb-12 max-w-5xl mx-auto w-full"
                  >
                    <div className="mb-6">
                      <h2
                        className="text-2xl sm:text-3xl font-extrabold tracking-tight"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        O que você deseja fazer?
                      </h2>
                      <p className="text-xs sm:text-sm mt-1 font-medium" style={{ color: theme.textSecondary }}>
                        Selecione o serviço para iniciar seu agendamento.
                      </p>
                    </div>

                    {/* Search and Category Filters */}
                    <div className="flex flex-col gap-4 mb-4">
                      {/* Search Bar */}
                      <div className="relative w-full max-w-md">
                        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                          <Search className="h-4 w-4 opacity-50" style={{ color: theme.textSecondary }} />
                        </div>
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Buscar serviço..."
                          className="w-full pl-10 pr-4 py-3 rounded-2xl text-sm transition-all focus:outline-none focus:ring-2"
                          style={{
                            background: isDark ? "rgba(255,255,255,0.04)" : "#FFFFFF",
                            border: `1px solid ${cardBorderColor}`,
                            color: theme.textPrimary,
                            boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
                          }}
                        />
                      </div>

                      {/* Category Filter with Drag / Scroll Affordance (img1) */}
                      {uniqueCategories.length > 0 && (
                        <div className="relative group/cat w-full">
                          {/* Left Fade Mask & Scroll Button */}
                          {canScrollLeft && (
                            <div
                              className="absolute left-0 top-0 bottom-2 z-20 flex items-center pr-4 pointer-events-none"
                              style={{
                                background: `linear-gradient(to right, ${theme.bg || '#0F0F11'} 65%, transparent)`,
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => scrollCategories('left')}
                                className="pointer-events-auto w-7 h-7 rounded-full shadow-lg flex items-center justify-center border transition-transform hover:scale-110 active:scale-95 cursor-pointer ml-0.5"
                                style={{
                                  background: cardBackground,
                                  borderColor: cardBorderColor,
                                  color: theme.textPrimary,
                                }}
                                aria-label="Rolar categorias para esquerda"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                            </div>
                          )}

                          {/* Scrollable Container */}
                          <div
                            ref={categoryScrollRef}
                            onScroll={checkCategoryScroll}
                            className="flex gap-2 overflow-x-auto pb-2 scrollbar-none items-center scroll-smooth cursor-grab active:cursor-grabbing select-none"
                          >
                            <button
                              onClick={() => setCategoryFilter('Todos')}
                              className="px-5 py-2.5 rounded-full text-[13px] font-bold whitespace-nowrap border transition-all cursor-pointer hover:opacity-90 active:scale-95 shrink-0"
                              style={{
                                color: categoryFilter === 'Todos' ? theme.btnPrimaryText : theme.textSecondary,
                                background: categoryFilter === 'Todos' ? accent : "transparent",
                                borderColor: categoryFilter === 'Todos' ? accent : cardBorderColor,
                              }}>
                              Todos
                            </button>
                            {uniqueCategories.map(cat => (
                              <button
                                key={cat}
                                onClick={() => setCategoryFilter(cat)}
                                className="px-5 py-2.5 rounded-full text-[13px] font-bold whitespace-nowrap border transition-all cursor-pointer hover:opacity-90 active:scale-95 shrink-0"
                                style={{
                                  color: categoryFilter === cat ? theme.btnPrimaryText : theme.textSecondary,
                                  background: categoryFilter === cat ? accent : "transparent",
                                  borderColor: categoryFilter === cat ? accent : cardBorderColor,
                                }}>
                                {cat}
                              </button>
                            ))}
                          </div>

                          {/* Right Fade Mask & Scroll Button (Visual affordance indicating more items) */}
                          {canScrollRight && (
                            <div
                              className="absolute right-0 top-0 bottom-2 z-20 flex items-center pl-6 pointer-events-none"
                              style={{
                                background: `linear-gradient(to left, ${theme.bg || '#0F0F11'} 65%, transparent)`,
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => scrollCategories('right')}
                                className="pointer-events-auto w-7 h-7 rounded-full shadow-lg flex items-center justify-center border transition-transform hover:scale-110 active:scale-95 cursor-pointer mr-0.5 animate-pulse hover:animate-none"
                                style={{
                                  background: cardBackground,
                                  borderColor: cardBorderColor,
                                  color: theme.textPrimary,
                                }}
                                aria-label="Rolar categorias para direita"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>




                    {/* Mode selector moved to individual service clicks */}

                    <AnimatePresence>
                      {bookingMode === 'home' && !isHomeLocationValidated && (
                        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                          <HomeLocationWizard
                            theme={theme}
                            storeCoords={storeCoords}
                            maxRadiusKm={maxHomeRadiusKm}
                            feeConfig={{
                              enabled: true,
                              feeType: settings?.home_fee_type || 'fixed',
                              feeAmount: settings?.home_fee_amount || 0,
                              feePerKm: settings?.home_fee_per_km || 0,
                              radiusKm: settings?.home_service_radius_km ?? 10
                            }}
                            onSuccess={(result) => {
                              setHomeLocationData(result);
                              setIsHomeLocationValidated(true);
                              setStep(2);
                            }}
                            onCancel={() => {
                              setBookingMode('instore');
                              setSelectedService(null);
                            }}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {(bookingMode === 'instore' || isHomeLocationValidated) && (
                      <>

                        {servicesList.length === 0 ? (
                          <div
                            className="flex flex-col items-center justify-center py-16 px-6 text-center rounded-3xl border"
                            style={{
                              borderColor: cardBorderColor,
                              background: cardBackground,
                              ...glassCardBackdrop,
                              boxShadow: cardShadowStyle,
                            }}
                          >
                            <div
                              className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3.5"
                              style={{ background: `${accent}15`, color: accent }}
                            >
                              <Scissors className="w-7 h-7" />
                            </div>
                            <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                              Nenhum serviço disponível
                            </h3>
                            <p className="text-xs mt-1 max-w-xs font-medium" style={{ color: theme.textSecondary }}>
                              O estabelecimento ainda não cadastrou serviços no catálogo.
                            </p>
                          </div>
                        ) : (
                          <>
                            {/* ──────────────── MOBILE LAYOUT (2-col Premium Grid) ──────────────── */}
                            <div className="md:hidden grid grid-cols-2 gap-3 w-full">
                              {visibleMobileServices.map((s, i) => {
                                const hasDiscount = s.original_price && s.original_price > s.price;
                                const discountPct = hasDiscount
                                  ? Math.round(((s.original_price - s.price) / s.original_price) * 100)
                                  : 0;

                                return (
                                  <motion.button
                                    key={`mob-${s.id}`}
                                    initial={{ opacity: 0, y: 12 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: i * 0.04 }}
                                    whileTap={{ scale: 0.97 }}
                                    onClick={() => {
                                      setInspectingService(s);
                                    }}
                                    className="group relative text-left rounded-[22px] overflow-hidden flex flex-col cursor-pointer"
                                    style={{
                                      background: isDark ? "rgba(255,255,255,0.04)" : "#FFFFFF",
                                      border: `1px solid ${isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)"}`,
                                      boxShadow: isDark
                                        ? "0 4px 20px rgba(0,0,0,0.2)"
                                        : "0 4px 20px rgba(0,0,0,0.06), 0 1px 4px rgba(0,0,0,0.04)",
                                    }}
                                  >
                                    {/* Top: Image or Icon placeholder */}
                                    <div className="relative w-full aspect-square overflow-hidden shrink-0">
                                      {s.photo_url ? (
                                        <img
                                          src={s.photo_url}
                                          alt={s.name}
                                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                                        />
                                      ) : (
                                        <div
                                          className="w-full h-full flex items-center justify-center"
                                          style={{ background: `${accent}15` }}
                                        >
                                          <Scissors className="w-8 h-8 opacity-60" style={{ color: accent }} />
                                        </div>
                                      )}

                                      {/* Gradient overlay at bottom of image */}
                                      <div
                                        className="absolute inset-0"
                                        style={{
                                          background: "linear-gradient(to top, rgba(0,0,0,0.45) 0%, transparent 55%)",
                                        }}
                                      />

                                      {/* Discount badge — bottom left over gradient */}
                                      {hasDiscount && (
                                        <span
                                          className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg text-[10px] font-extrabold shadow-md"
                                          style={{ background: accent, color: theme.btnPrimaryText }}
                                        >
                                          -{discountPct}%
                                        </span>
                                      )}

                                      {/* Service mode badge — top right */}
                                      {s.service_mode === 'home' && (
                                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-lg text-[9px] font-bold text-white bg-black/50 backdrop-blur-sm flex items-center gap-1">
                                          <Home className="w-2.5 h-2.5" /> Domicílio
                                        </span>
                                      )}
                                      {s.service_mode === 'both' && (
                                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-lg text-[9px] font-bold text-white bg-black/50 backdrop-blur-sm flex items-center gap-1">
                                          <MapPin className="w-2.5 h-2.5" /> Local/Dom.
                                        </span>
                                      )}
                                    </div>

                                    {/* Bottom: Info */}
                                    <div className="flex flex-col p-3 gap-1.5 flex-1">
                                      <h3
                                        className="text-[13px] font-bold leading-tight line-clamp-2"
                                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                                      >
                                        {s.name}
                                      </h3>

                                      {s.description && (
                                        <p
                                          className="text-[11px] leading-snug line-clamp-2"
                                          style={{ color: theme.textSecondary }}
                                        >
                                          {s.description}
                                        </p>
                                      )}

                                      <div className="flex items-end justify-between gap-1 mt-auto pt-1">
                                        <div className="flex flex-col">
                                          <span
                                            className="text-[14px] font-extrabold tracking-tight leading-none"
                                            style={{ color: accent, fontFamily: theme.fontSerif }}
                                          >
                                            {money(s.price)}
                                          </span>
                                          {hasDiscount && (
                                            <span
                                              className="text-[10px] line-through font-medium mt-0.5"
                                              style={{ color: theme.textMuted }}
                                            >
                                              {money(s.original_price)}
                                            </span>
                                          )}
                                        </div>

                                        <span
                                          className="flex items-center gap-1 text-[10px] font-semibold shrink-0"
                                          style={{ color: theme.textMuted }}
                                        >
                                          <Clock className="w-3 h-3 opacity-70" />
                                          {formatDuration(s.duration_minutes)}
                                        </span>
                                      </div>
                                    </div>
                                  </motion.button>
                                );
                              })}
                            </div>

                            {/* Mobile Pagination */}
                            <div className="md:hidden mt-6 mb-2">
                              <Pagination totalPages={mobileServicePages} />
                            </div>

                            {/* ──────────────── DESKTOP LAYOUT (Original Grid) ──────────────── */}
                            <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 w-full">
                              {visibleDesktopServices.map((s, i) => {
                                const hasDiscount = s.original_price && s.original_price > s.price;
                                const discountPct = hasDiscount
                                  ? Math.round(((s.original_price - s.price) / s.original_price) * 100)
                                  : 0;

                                return (
                                  <motion.button
                                    key={`desk-${s.id}`}
                                    initial={{ opacity: 0, y: 12 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: i * 0.04 }}
                                    whileHover={{ y: -3 }}
                                    whileTap={{ scale: 0.98 }}
                                    onClick={() => {
                                      setInspectingService(s);
                                    }}
                                    className="group relative text-left rounded-[26px] overflow-hidden border transition-all duration-200 flex flex-col cursor-pointer"
                                    style={{
                                      borderColor: cardBorderColor,
                                      background: cardBackground,
                                      ...glassCardBackdrop,
                                      boxShadow: cardShadowStyle,
                                    }}
                                  >
                                    {/* Service Photo */}
                                    {s.photo_url ? (
                                      <div className="relative h-56 lg:h-64 overflow-hidden bg-neutral-900 w-full">
                                        <img
                                          src={s.photo_url}
                                          alt={s.name}
                                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                                        />
                                        <div
                                          className="absolute inset-0"
                                          style={{
                                            background:
                                              "linear-gradient(to top, rgba(0,0,0,0.6) 0%, transparent 60%)",
                                          }}
                                        />
                                        {hasDiscount && (
                                          <span
                                            className="absolute top-3 left-3 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-sm"
                                            style={{ background: accent, color: theme.btnPrimaryText }}
                                          >
                                            -{discountPct}%
                                          </span>
                                        )}
                                        {s.category && (
                                          <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-white bg-black/60 backdrop-blur-md">
                                            {s.category}
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <div
                                        className="h-20 flex items-center justify-between px-5 border-b w-full"
                                        style={{
                                          borderColor: cardBorderColor,
                                          background: `${accent}0a`,
                                        }}
                                      >
                                        <div
                                          className="w-10 h-10 rounded-xl flex items-center justify-center"
                                          style={{ background: `${accent}15`, color: accent }}
                                        >
                                          <Scissors className="w-5 h-5" />
                                        </div>
                                        {s.category && (
                                          <span
                                            className="px-2.5 py-0.5 rounded-full text-[10px] font-bold"
                                            style={{ background: `${accent}15`, color: accent }}
                                          >
                                            {s.category}
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {/* Service Details */}
                                    <div className="p-4 sm:p-5 flex flex-col flex-1 w-full">
                                      <div className="flex items-start justify-between gap-2 mb-1">
                                        <h3
                                          className="text-base font-bold leading-snug"
                                          style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                                        >
                                          {s.name}
                                        </h3>
                                      </div>
                                      <div className="flex items-center gap-1.5 mb-2 text-[10px] font-medium" style={{ color: theme.textSecondary }}>
                                        {s.service_mode === 'home' ? (
                                          <><Home className="w-3 h-3" /> <span>À Domicílio</span></>
                                        ) : s.service_mode === 'both' ? (
                                          <><MapPin className="w-3 h-3" /> <span>Local ou Domicílio</span></>
                                        ) : (
                                          <><Store className="w-3 h-3" /> <span>No Local</span></>
                                        )}
                                      </div>

                                      {s.description && (
                                        <p
                                          className="text-xs leading-relaxed mb-3 line-clamp-2"
                                          style={{ color: theme.textSecondary }}
                                        >
                                          {s.description}
                                        </p>
                                      )}

                                      <div
                                        className="flex items-center justify-between pt-3 mt-auto border-t w-full"
                                        style={{ borderColor: cardBorderColor }}
                                      >
                                        <span
                                          className="flex items-center gap-1.5 text-xs font-semibold"
                                          style={{ color: theme.textMuted }}
                                        >
                                          <Clock className="w-3.5 h-3.5" /> {formatDuration(s.duration_minutes)}
                                        </span>
                                        <div className="text-right">
                                          {hasDiscount && (
                                            <span
                                              className="text-[10px] line-through block"
                                              style={{ color: theme.textMuted }}
                                            >
                                              {money(s.original_price)}
                                            </span>
                                          )}
                                          <span
                                            className="text-base font-black"
                                            style={{ color: accent, fontFamily: theme.fontSerif }}
                                          >
                                            {money(s.price)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </motion.button>
                                );
                              })}
                            </div>

                            {/* Desktop Pagination */}
                            <div className="hidden md:block mt-8 mb-4">
                              <Pagination totalPages={desktopServicePages} />
                            </div>
                          </>
                        )}
                      </>
                    )}

                  </motion.div>
                )}

                {/* ───────────────── STEP 2: PROFESSIONAL ───────────────── */}
                {step === 2 && (
                  <motion.div
                    key="s2"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="px-5 lg:px-10 py-6 sm:py-8 pb-32 lg:pb-12 max-w-4xl mx-auto w-full"
                  >
                    <div className="mb-6">
                      <h2
                        className="text-2xl sm:text-3xl font-extrabold tracking-tight"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        Com quem prefere ser atendido?
                      </h2>
                      <p className="text-xs sm:text-sm mt-1 font-medium" style={{ color: theme.textSecondary }}>
                        Escolha um profissional ou deixe o sistema encontrar o primeiro horário livre.
                      </p>
                    </div>

                    {availableProfessionals.length === 0 && bookingMode === 'home' ? (
                      <div className="p-6 rounded-3xl border text-center" style={{ borderColor: theme.borderActive, background: theme.inputBg }}>
                        <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: `${theme.accent}15`, color: theme.accent }}>
                          <Store className="w-6 h-6" />
                        </div>
                        <h3 className="text-base font-bold mb-2" style={{ color: theme.textPrimary }}>
                          Não há profissionais para o seu endereço
                        </h3>
                        <p className="text-xs sm:text-sm mb-5 max-w-md mx-auto" style={{ color: theme.textSecondary }}>
                          Nenhum profissional está disponível para realizar este serviço na sua localização atual. Que tal realizar o atendimento no estabelecimento?
                        </p>
                        <button
                          onClick={() => setBookingMode('instore')}
                          className="px-6 py-3 rounded-xl text-sm font-bold transition-all shadow-sm"
                          style={{ background: theme.accent, color: theme.btnPrimaryText }}
                        >
                          Ir ao estabelecimento
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* ──────────────── MOBILE LAYOUT (List) ──────────────── */}
                        <div className="md:hidden flex flex-col gap-3 w-full max-w-xl mx-auto">
                          {/* Anyone Option */}
                          {bookingMode !== 'home' && (
                            <motion.button
                              whileHover={{ scale: 1.02 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={() => {
                                setSelectedPro("any");
                                setStep(3);
                              }}
                              className="group relative rounded-[26px] border-2 p-4 flex items-center text-left transition-all cursor-pointer"
                              style={{
                                borderColor: `${accent}60`,
                                background: isDark ? `${accent}14` : `${accent}10`,
                                ...glassCardBackdrop,
                                boxShadow: cardShadowStyle,
                              }}
                            >
                              <div
                                className="w-[72px] h-[72px] sm:w-[84px] sm:h-[84px] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm transition-transform group-hover:scale-105"
                                style={{ background: `${accent}20`, color: accent }}
                              >
                                <Zap className="w-7 h-7 sm:w-8 sm:h-8" />
                              </div>

                              <div className="flex flex-col flex-1 min-w-0">
                                <h3 className="font-bold text-base sm:text-lg truncate" style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}>
                                  Qualquer profissional
                                </h3>
                                <p className="text-xs sm:text-sm mt-0.5 font-medium truncate" style={{ color: theme.textSecondary }}>
                                  Encontrar o horário mais rápido
                                </p>
                              </div>

                              <div className="shrink-0 pl-3 flex items-center">
                                <span
                                  className="hidden sm:inline-block mr-3 text-[10px] font-bold px-2 py-0.5 rounded-full"
                                  style={{ background: `${accent}20`, color: accent }}
                                >
                                  Recomendado
                                </span>
                                <ChevronRight className="w-5 h-5 opacity-40 group-hover:opacity-100 transition-opacity group-hover:translate-x-1" style={{ color: theme.textSecondary }} />
                              </div>
                            </motion.button>
                          )}

                          {/* Professional Cards */}
                          {availableProfessionals.map((p, i) => (
                            <motion.button
                              key={`mob-pro-${p.id}`}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: i * 0.04 }}
                              whileHover={{ scale: 1.02 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={() => {
                                setSelectedPro(p);
                                setStep(3);
                              }}
                              className="group relative rounded-[26px] border p-4 flex items-center text-left transition-all cursor-pointer"
                              style={{
                                borderColor: cardBorderColor,
                                background: cardBackground,
                                ...glassCardBackdrop,
                                boxShadow: cardShadowStyle,
                              }}
                            >
                              {p.photo_url ? (
                                <img
                                  src={p.photo_url}
                                  alt={p.name}
                                  className="w-[72px] h-[72px] sm:w-[84px] sm:h-[84px] rounded-full object-cover mr-4 shrink-0 shadow-sm transition-transform group-hover:scale-105"
                                />
                              ) : (
                                <div
                                  className="w-[72px] h-[72px] sm:w-[84px] sm:h-[84px] rounded-full flex items-center justify-center mr-4 shrink-0 border transition-transform group-hover:scale-105"
                                  style={{
                                    borderColor: cardBorderColor,
                                    background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                  }}
                                >
                                  <User className="w-7 h-7 sm:w-8 sm:h-8" style={{ color: theme.textMuted }} />
                                </div>
                              )}

                              <div className="flex flex-col flex-1 min-w-0">
                                <h3
                                  className="font-bold text-base sm:text-lg truncate"
                                  style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                                >
                                  {p.name}
                                </h3>
                                <p className="text-xs sm:text-sm mt-0.5 truncate font-medium" style={{ color: theme.textSecondary }}>
                                  {p.role_title || "Profissional"}
                                </p>
                              </div>

                              <div className="shrink-0 pl-3">
                                <ChevronRight className="w-5 h-5 opacity-40 group-hover:opacity-100 transition-opacity group-hover:translate-x-1" style={{ color: theme.textSecondary }} />
                              </div>
                            </motion.button>
                          ))}
                        </div>

                        {/* ──────────────── DESKTOP LAYOUT (Original Grid) ──────────────── */}
                        <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 w-full">
                          {/* Anyone Option */}
                          {bookingMode !== 'home' && (
                            <motion.button
                              whileHover={{ y: -3 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={() => {
                                setSelectedPro("any");
                                setStep(3);
                              }}
                              className="group relative rounded-[26px] border-2 p-5 sm:p-6 flex flex-col items-center justify-center text-center transition-all cursor-pointer"
                              style={{
                                borderColor: `${accent}60`,
                                background: isDark ? `${accent}14` : `${accent}10`,
                                ...glassCardBackdrop,
                                boxShadow: cardShadowStyle,
                              }}
                            >
                              <div
                                className="w-[84px] h-[84px] rounded-full flex items-center justify-center mb-3 shadow-md mx-auto"
                                style={{ background: `${accent}20`, color: accent }}
                              >
                                <Zap className="w-8 h-8" />
                              </div>
                              <p className="font-bold text-xs sm:text-sm" style={{ color: theme.textPrimary }}>
                                Qualquer profissional
                              </p>
                              <p className="text-[11px] mt-0.5 font-medium" style={{ color: theme.textSecondary }}>
                                Horário mais rápido
                              </p>
                              <span
                                className="mt-2.5 text-[9px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: `${accent}20`, color: accent }}
                              >
                                Recomendado
                              </span>
                            </motion.button>
                          )}

                          {/* Professional Cards */}
                          {availableProfessionals.map((p, i) => (
                            <motion.button
                              key={`desk-pro-${p.id}`}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: i * 0.04 }}
                              whileHover={{ y: -3 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={() => {
                                setSelectedPro(p);
                                setStep(3);
                              }}
                              className="group relative rounded-[26px] border p-5 sm:p-6 flex flex-col items-center text-center transition-all cursor-pointer"
                              style={{
                                borderColor: cardBorderColor,
                                background: cardBackground,
                                ...glassCardBackdrop,
                                boxShadow: cardShadowStyle,
                              }}
                            >
                              {p.photo_url ? (
                                <img
                                  src={p.photo_url}
                                  alt={p.name}
                                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover mb-3 shadow-md mx-auto"
                                />
                              ) : (
                                <div
                                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center mb-3 border mx-auto"
                                  style={{
                                    borderColor: cardBorderColor,
                                    background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                  }}
                                >
                                  <User className="w-10 h-10" style={{ color: theme.textMuted }} />
                                </div>
                              )}
                              <p
                                className="font-bold text-xs sm:text-sm"
                                style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                              >
                                {p.name}
                              </p>
                              <p className="text-[11px] mt-0.5 truncate w-full font-medium" style={{ color: theme.textSecondary }}>
                                {p.role_title || "Profissional"}
                              </p>
                            </motion.button>
                          ))}
                        </div>
                      </>
                    )}
                  </motion.div>
                )}

                {/* ───────────────── STEP 3: DATE & TIME ───────────────── */}
                {step === 3 && (
                  <motion.div
                    key="s3"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="px-5 lg:px-10 py-6 sm:py-8 pb-32 lg:pb-12 max-w-4xl mx-auto w-full space-y-6 sm:space-y-8"
                  >
                    <div>
                      <h2
                        className="text-2xl sm:text-3xl font-extrabold tracking-tight"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        Quando você prefere?
                      </h2>
                      <p className="text-xs sm:text-sm mt-1 font-medium" style={{ color: theme.textSecondary }}>
                        Selecione o melhor dia e horário na agenda.
                      </p>
                    </div>

                    {/* Horizontal Date Carousel */}
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: theme.textSecondary }}>
                          Selecione o Dia
                        </p>
                        {!hasScrolledDates && availableDays.length > 4 && (
                          <div className="flex items-center gap-1 text-[11px] font-medium" style={{ color: theme.textMuted }}>
                            <span>Deslize para ver mais</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </div>

                      <div
                        className="flex gap-2.5 sm:gap-3 overflow-x-auto pt-1 pb-3 scrollbar-none"
                        onScroll={() => setHasScrolledDates(true)}
                      >
                        {availableDays.map(({ date: d, isOpen }) => {
                          const isSel = selectedDate?.getTime() === d.getTime();
                          const isToday = d.getTime() === startOfDay(new Date()).getTime();

                          return (
                            <button
                              key={d.getTime()}
                              type="button"
                              disabled={!isOpen}
                              onClick={() => {
                                if (!isOpen) return;
                                setHasScrolledDates(true);
                                setSelectedDate(d);
                                setSelectedTime(null);
                              }}
                              className="shrink-0 w-[68px] sm:w-[76px] py-3.5 rounded-2xl text-center border transition-all active:scale-95 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer"
                              style={{
                                borderColor: isSel ? accent : cardBorderColor,
                                background: isSel
                                  ? theme.btnPrimaryBg || accent
                                  : cardBackground,
                                ...(!isSel ? glassCardBackdrop : {}),
                                color: isSel ? theme.btnPrimaryText : theme.textPrimary,
                                boxShadow: isSel
                                  ? `inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 18px ${accent}45`
                                  : cardShadowStyle,
                              }}
                            >
                              <p
                                className="text-[10px] uppercase font-bold tracking-wider mb-1"
                                style={{
                                  opacity: isSel ? 0.9 : 0.7,
                                  color: isSel ? theme.btnPrimaryText : theme.textMuted,
                                }}
                              >
                                {isToday ? "Hoje" : WEEKDAYS[d.getDay()]}
                              </p>
                              <p
                                className="text-xl sm:text-2xl font-black leading-none"
                                style={{
                                  color: isSel ? theme.btnPrimaryText : theme.textPrimary,
                                  fontFamily: theme.fontSerif,
                                }}
                              >
                                {format(d, "dd")}
                              </p>
                              <p
                                className="text-[10px] uppercase font-semibold mt-1"
                                style={{
                                  opacity: isSel ? 0.9 : 0.7,
                                  color: isSel ? theme.btnPrimaryText : theme.textMuted,
                                }}
                              >
                                {format(d, "MMM", { locale: ptBR })}
                              </p>
                            </button>
                          );
                        })}

                        {horizonData.hasMore && (
                          <button
                            type="button"
                            onClick={() => setVisibleDaysLimit((prev) => prev + CAROUSEL_LOAD_MORE_STEP)}
                            className="shrink-0 px-4 py-3.5 rounded-2xl text-center border transition-all active:scale-95 cursor-pointer flex flex-col items-center justify-center gap-1"
                            style={{
                              borderColor: cardBorderColor,
                              background: cardBackground,
                              ...glassCardBackdrop,
                              color: accent,
                              boxShadow: cardShadowStyle,
                            }}
                          >
                            <Plus className="w-4 h-4" />
                            <span className="text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                              Mais datas
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Time Slot Grid */}
                    <AnimatePresence>
                      {selectedDate && (
                        <motion.div
                          key={`slots-${selectedDate?.toDateString()}-${selectedService?.id}`}
                          ref={timeSlotsRef}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="pt-2"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                            <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: theme.textSecondary }}>
                              Horários em {format(selectedDate, "dd 'de' MMMM", { locale: ptBR })}
                            </p>
                            {additionalServices.length > 0 && (
                              <div className="inline-flex items-center gap-2 text-[11px] font-semibold px-2.5 py-1 rounded-full border" style={{ borderColor: `${accent}35`, background: `${accent}12`, color: theme.textPrimary }}>
                                <span className="truncate max-w-[210px] sm:max-w-xs">
                                  {allServicesLabel} ({formatDuration(totalDurationMinutes)})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAdditionalServices([])}
                                  className="underline font-bold cursor-pointer shrink-0"
                                  style={{ color: accent }}
                                >
                                  Remover extras
                                </button>
                              </div>
                            )}
                          </div>

                          <SlotGrid
                            allSlots={availableSlots}
                            selectedTime={selectedTime || ""}
                            onSelect={setSelectedTime}
                            accent={accent}
                            theme={theme}
                            isDark={isDark}
                          />

                          {/* Reveal Continue Button */}
                          <AnimatePresence>
                            {selectedDate && selectedTime && (
                              <motion.div
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="mt-8"
                                ref={confirmBtnRef}
                              >
                                <motion.button
                                  whileHover={{ scale: 1.01 }}
                                  whileTap={{ scale: 0.99 }}
                                  onClick={() => setStep(4)}
                                  className="w-full py-4 rounded-2xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-transform cursor-pointer shadow-lg"
                                  style={{
                                    background: theme.btnPrimaryBg || accent,
                                    color: theme.btnPrimaryText,
                                    boxShadow: 'none',
                                  }}
                                >
                                  <span>Continuar para confirmação</span>
                                  <ArrowRight className="w-4 h-4" />
                                </motion.button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}

                {/* ───────────────── STEP 4: CONFIRMATION & PAYMENT (MINIMALIST & AIRY) ───────────────── */}
                {step === 4 && (
                  <motion.div
                    key="s4"
                    ref={step4Ref}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="px-5 sm:px-8 lg:px-10 py-6 sm:py-10 max-w-5xl mx-auto w-full pb-44 lg:pb-16"
                  >
                    {/* Header Minimalista com Respiro */}
                    <div className="mb-7 sm:mb-8">
                      <h2
                        className="text-2xl sm:text-3xl font-extrabold tracking-tight"
                        style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                      >
                        Confirmar agendamento
                      </h2>
                      <p className="text-xs sm:text-sm mt-1.5 font-medium" style={{ color: theme.textSecondary }}>
                        Confira os detalhes com calma antes de concluir sua reserva.
                      </p>
                    </div>

                    {/* Grid Equilibrado: Coluna Principal Arejada + Resumo Fixo no Desktop */}
                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 sm:gap-8 items-start">
                      {/* Coluna Principal */}
                      <div className="space-y-6 sm:space-y-7">
                        {/* 1. Card: Seu Agendamento (Liquid Glass) */}
                        <div
                          className="rounded-[28px] p-5 sm:p-7 border"
                          style={{
                            background: cardBackground,
                            borderColor: cardBorderColor,
                            ...glassCardBackdrop,
                            boxShadow: cardShadowStyle,
                          }}
                        >
                          {/* Linha de Data, Horário e Profissional */}
                          <div
                            className="flex items-start justify-between gap-4 pb-4 border-b"
                            style={{ borderColor: isDark ? "rgba(255,255,255,0.07)" : "#F1F5F9" }}
                          >
                            <div className="min-w-0 space-y-1">
                              <p className="text-sm sm:text-base font-bold leading-snug" style={{ color: theme.textPrimary }}>
                                {selectedDate ? format(selectedDate, "dd 'de' MMMM", { locale: ptBR }) : ""}
                                {selectedTime
                                  ? sequentialSchedule && selectedServicesList.length > 1
                                    ? ` · ${sequentialSchedule.startTime} às ${sequentialSchedule.endTime}`
                                    : ` às ${selectedTime}`
                                  : ""}
                              </p>
                              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                                {proName} · {formatDuration(totalDurationMinutes)}
                              </p>
                              {bookingMode === "home" && (
                                <p className="text-xs font-medium flex items-center gap-1.5 pt-0.5" style={{ color: theme.textSecondary }}>
                                  <Home className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                                  <span className="truncate">
                                    A domicílio{homeLocationData?.address ? ` · ${homeLocationData.address}` : ""}
                                  </span>
                                </p>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setStep(3)}
                              className="text-xs font-bold shrink-0 px-3 py-1.5 rounded-xl transition-opacity hover:opacity-80 cursor-pointer"
                              style={{
                                background: isDark ? "rgba(255,255,255,0.05)" : "#F8FAFC",
                                color: accent,
                              }}
                            >
                              Alterar
                            </button>
                          </div>

                          {/* Lista Limpa de Serviços com Miniatura */}
                          <div
                            className="divide-y"
                            style={{ borderColor: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9" }}
                          >
                            {(sequentialSchedule?.items || selectedServicesList.map((svc: any) => ({
                              service: svc,
                              startTime: selectedTime || "",
                              endTime: "",
                              durationMinutes: Number(svc?.duration_minutes) || 30,
                            }))).map((item, idx) => (
                              <div
                                key={`${item.service?.id || idx}-${idx}`}
                                className="py-4 flex items-center justify-between gap-3.5"
                                style={{
                                  borderColor: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9",
                                }}
                              >
                                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                  {/* Miniatura sutil do serviço */}
                                  <div
                                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center"
                                    style={{
                                      background: `${accent}12`,
                                      border: `1px solid ${isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)"}`,
                                    }}
                                  >
                                    {item.service?.photo_url ? (
                                      <img
                                        src={item.service.photo_url}
                                        alt={item.service.name}
                                        className="w-full h-full object-cover"
                                        loading="lazy"
                                      />
                                    ) : (
                                      <Scissors className="w-4 h-4 opacity-75" style={{ color: accent }} />
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold truncate" style={{ color: theme.textPrimary }}>
                                      {item.service?.name}
                                    </p>
                                    <p className="text-xs font-medium mt-0.5" style={{ color: theme.textSecondary }}>
                                      {selectedServicesList.length > 1 && item.startTime && item.endTime
                                        ? `${item.startTime} às ${item.endTime} · ${formatDuration(item.durationMinutes)}`
                                        : formatDuration(item.durationMinutes)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0">
                                  <span className="text-sm font-extrabold" style={{ color: theme.textPrimary }}>
                                    {money(item.service?.price ?? 0)}
                                  </span>
                                  {idx > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveAdditionalService(item.service.id)}
                                      aria-label={`Remover ${item.service?.name}`}
                                      title="Remover serviço"
                                      className="w-7 h-7 rounded-full flex items-center justify-center transition-colors hover:opacity-80 cursor-pointer"
                                      style={{
                                        background: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9",
                                        color: theme.textSecondary,
                                      }}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Ação Minimalista Estilo Apple com Toque Suave da Cor do Salão */}
                          {allowMultipleServices && !tenant?.isDemo && totalExtraCatalogCount > 0 && (
                            <div
                              className="pt-3 border-t"
                              style={{ borderColor: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9" }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setAddServiceFeedback(null);
                                  setShowAddServicePicker(true);
                                }}
                                className="group w-full rounded-2xl px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-opacity hover:opacity-90 active:opacity-75 cursor-pointer"
                                style={{
                                  background: isDark ? `${accent}14` : `${accent}0d`,
                                }}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div
                                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0"
                                    style={{
                                      background: `${accent}1a`,
                                      color: accent,
                                    }}
                                  >
                                    <PlusCircle className="w-5 h-5 stroke-[1.75]" />
                                  </div>
                                  <span className="text-sm font-semibold truncate" style={{ color: accent }}>
                                    {additionalServices.length > 0 ? "Incluir mais um serviço" : "Incluir outro serviço"}
                                  </span>
                                </div>

                                <ChevronRight
                                  className="w-4 h-4 shrink-0 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                                  style={{ color: accent }}
                                />
                              </button>
                            </div>
                          )}

                          {/* Resumo discreto de taxas a domicílio / subtotal quando houver mais de 1 item ou atendimento a domicílio */}
                          {(selectedServicesList.length > 1 || (bookingMode === "home" && (travelFee > 0 || serviceHomeExtra > 0))) && (
                            <div
                              className="pt-3.5 pb-1 border-t space-y-1.5 text-xs"
                              style={{ borderColor: isDark ? "rgba(255,255,255,0.07)" : "#F1F5F9" }}
                            >
                              {bookingMode === "home" && travelFee > 0 && (
                                <div className="flex justify-between" style={{ color: theme.textSecondary }}>
                                  <span>Taxa de deslocamento</span>
                                  <span className="font-semibold" style={{ color: theme.textPrimary }}>{money(travelFee)}</span>
                                </div>
                              )}
                              {bookingMode === "home" && serviceHomeExtra > 0 && (
                                <div className="flex justify-between" style={{ color: theme.textSecondary }}>
                                  <span>Adicional a domicílio</span>
                                  <span className="font-semibold" style={{ color: theme.textPrimary }}>{money(serviceHomeExtra)}</span>
                                </div>
                              )}
                              <div className="flex justify-between items-center pt-1">
                                <span className="font-semibold" style={{ color: theme.textSecondary }}>
                                  Valor total ({selectedServicesList.length} {selectedServicesList.length === 1 ? "serviço" : "serviços"})
                                </span>
                                <span className="text-sm sm:text-base font-extrabold" style={{ color: theme.textPrimary }}>
                                  {money(total)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 2. Card: Seus Dados (Liquid Glass) */}
                        <div
                          ref={inputsRef}
                          className="p-5 sm:p-7 rounded-[28px] border"
                          style={{
                            background: cardBackground,
                            borderColor: cardBorderColor,
                            ...glassCardBackdrop,
                            boxShadow: cardShadowStyle,
                          }}
                        >
                          <h3 className="text-sm sm:text-base font-bold mb-5" style={{ color: theme.textPrimary }}>
                            Seus dados
                          </h3>

                          <div className="space-y-5">
                            {/* WhatsApp / Telefone */}
                            <div>
                              <label
                                className="block text-xs font-semibold mb-2 transition-colors"
                                style={{ color: phoneFieldError ? "#EF4444" : theme.textSecondary }}
                              >
                                WhatsApp com DDD
                              </label>
                              <div className="relative">
                                <input
                                  ref={phoneInputRef}
                                  type="tel"
                                  inputMode="numeric"
                                  autoComplete="tel"
                                  placeholder="(27) 99999-9999"
                                  value={customerPhone}
                                  onChange={(e) => {
                                    const formatted = phoneFormat.format(e.target.value);
                                    setCustomerPhone(formatted);
                                    if (phoneFieldError) setPhoneFieldError("");
                                    if (errorMsg) setErrorMsg("");
                                  }}
                                  maxLength={phoneFormat.maxLength}
                                  className="w-full h-12 rounded-2xl border pl-4 pr-10 text-sm font-medium focus:outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-zinc-500"
                                  style={{
                                    background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                    borderColor: phoneFieldError
                                      ? "#EF4444"
                                      : phoneFormat.validate(customerPhone)
                                        ? "#10B981"
                                        : cardBorderColor,
                                    boxShadow: phoneFieldError
                                      ? "0 0 0 2px rgba(239, 68, 68, 0.15)"
                                      : "none",
                                    color: theme.textPrimary,
                                  }}
                                  onFocus={(e) => {
                                    if (!phoneFieldError) e.target.style.borderColor = accent;
                                  }}
                                  onBlur={(e) => {
                                    if (customerPhone.trim()) {
                                      const check = phoneFormat.validateWithDetail(customerPhone);
                                      if (!check.valid) {
                                        setPhoneFieldError(check.error || "Digite seu telefone com DDD. Ex: (27) 99999-9999");
                                        e.target.style.borderColor = "#EF4444";
                                        return;
                                      }
                                    }
                                    if (!phoneFieldError) {
                                      e.target.style.borderColor = phoneFormat.validate(customerPhone)
                                        ? "#10B981"
                                        : cardBorderColor;
                                    }
                                  }}
                                />
                                {phoneFormat.validate(customerPhone) && !phoneFieldError && (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                )}
                              </div>
                              {phoneFieldError && (
                                <p className="mt-1.5 text-xs font-medium flex items-center gap-1.5 text-[#EF4444]">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{phoneFieldError}</span>
                                </p>
                              )}
                            </div>

                            {/* Nome */}
                            <div>
                              <label
                                className="block text-xs font-semibold mb-2 transition-colors"
                                style={{ color: nameFieldError ? "#EF4444" : theme.textSecondary }}
                              >
                                Seu nome
                              </label>
                              <div className="relative">
                                <input
                                  ref={nameInputRef}
                                  type="text"
                                  autoComplete="name"
                                  placeholder="Como prefere ser chamado(a)"
                                  value={customerName}
                                  onChange={(e) => {
                                    setCustomerName(e.target.value);
                                    if (nameFieldError) setNameFieldError("");
                                    if (errorMsg) setErrorMsg("");
                                  }}
                                  className="w-full h-12 rounded-2xl border pl-4 pr-10 text-sm font-medium focus:outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-zinc-500"
                                  style={{
                                    background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                    borderColor: nameFieldError
                                      ? "#EF4444"
                                      : customerName.trim().length >= 2
                                        ? "#10B981"
                                        : cardBorderColor,
                                    boxShadow: nameFieldError
                                      ? "0 0 0 2px rgba(239, 68, 68, 0.15)"
                                      : "none",
                                    color: theme.textPrimary,
                                  }}
                                  onFocus={(e) => {
                                    if (!nameFieldError) e.target.style.borderColor = accent;
                                  }}
                                  onBlur={(e) => {
                                    if (!nameFieldError) {
                                      e.target.style.borderColor =
                                        customerName.trim().length >= 2 ? "#10B981" : cardBorderColor;
                                    }
                                  }}
                                />
                                {customerName.trim().length >= 2 && !nameFieldError && (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                )}
                              </div>
                              {nameFieldError && (
                                <p className="mt-1.5 text-xs font-medium flex items-center gap-1.5 text-[#EF4444]">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{nameFieldError}</span>
                                </p>
                              )}
                            </div>

                            {/* Observações (Sob Demanda) */}
                            {!showNotesInput && !customerNotes ? (
                              <button
                                type="button"
                                onClick={() => setShowNotesInput(true)}
                                className="text-xs font-semibold inline-flex items-center gap-1.5 pt-0.5 hover:opacity-80 transition-opacity cursor-pointer"
                                style={{ color: theme.textSecondary }}
                              >
                                <Plus className="w-3.5 h-3.5" style={{ color: accent }} />
                                <span>Adicionar observação para o profissional (opcional)</span>
                              </button>
                            ) : (
                              <div>
                                <div className="flex items-center justify-between mb-2">
                                  <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                                    Observação (opcional)
                                  </label>
                                  {!customerNotes && (
                                    <button
                                      type="button"
                                      onClick={() => setShowNotesInput(false)}
                                      className="text-[11px] font-medium hover:underline cursor-pointer"
                                      style={{ color: theme.textMuted }}
                                    >
                                      Ocultar
                                    </button>
                                  )}
                                </div>
                                <textarea
                                  placeholder="Alguma preferência ou detalhe para o atendimento?"
                                  value={customerNotes}
                                  onChange={(e) => setCustomerNotes(e.target.value)}
                                  rows={2}
                                  className="w-full rounded-2xl border p-3.5 text-sm font-normal focus:outline-none resize-none transition-all placeholder:text-slate-400 dark:placeholder:text-zinc-500"
                                  style={{
                                    background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                    borderColor: cardBorderColor,
                                    color: theme.textPrimary,
                                  }}
                                  onFocus={(e) => (e.target.style.borderColor = accent)}
                                  onBlur={(e) => (e.target.style.borderColor = cardBorderColor)}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 3. Card: Pagamento (Liquid Glass) */}
                        <div
                          className="p-5 sm:p-7 rounded-[28px] border space-y-5"
                          style={{
                            background: cardBackground,
                            borderColor: cardBorderColor,
                            ...glassCardBackdrop,
                            boxShadow: cardShadowStyle,
                          }}
                        >
                          <h3 className="text-sm sm:text-base font-bold" style={{ color: theme.textPrimary }}>
                            {allowedPaymentScopes.length === 1 && allowedPaymentScopes[0].key === "local"
                              ? "Pagamento"
                              : "Como prefere pagar?"}
                          </h3>

                          {allowedPaymentScopes.length === 1 && allowedPaymentScopes[0].key === "local" ? (
                            <div className="flex items-center justify-between gap-4">
                              <div className="space-y-0.5">
                                <p className="text-xs sm:text-sm font-bold" style={{ color: theme.textPrimary }}>
                                  Pagamento no local
                                </p>
                                <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                                  Você não paga nada agora. O acerto é feito no estabelecimento.
                                </p>
                              </div>
                              <span className="text-sm sm:text-base font-extrabold shrink-0" style={{ color: theme.textPrimary }}>
                                {money(total)}
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {allowedPaymentScopes.map(({ key }) => {
                                const isSelected = paymentScope === key;
                                const depositPercentVal = settings?.deposit_percentage || 50;
                                const partialNowVal = total * (depositPercentVal / 100);
                                const partialRemainingVal = Math.max(0, total - partialNowVal);

                                const optionTitle =
                                  key === "partial"
                                    ? `Entrada de ${depositPercentVal}%`
                                    : key === "full"
                                      ? "Valor total agora"
                                      : "Pagar no local";

                                const optionSub =
                                  key === "partial"
                                    ? `Restante de ${money(partialRemainingVal)} no dia do atendimento`
                                    : key === "full"
                                      ? "Nada pendente para o dia do atendimento"
                                      : `Pague ${money(total)} diretamente no estabelecimento`;

                                const payNowDisplay =
                                  key === "partial"
                                    ? money(partialNowVal)
                                    : key === "full"
                                      ? money(total)
                                      : "R$ 0 agora";

                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => setPaymentScope(key)}
                                    className="w-full rounded-2xl p-4 text-left border transition-all cursor-pointer flex items-center justify-between gap-3"
                                    style={{
                                      borderColor: isSelected ? accent : cardBorderColor,
                                      background: isSelected
                                        ? `${accent}${isDark ? "12" : "0a"}`
                                        : isDark
                                          ? "rgba(255,255,255,0.02)"
                                          : "#F8FAFC",
                                    }}
                                  >
                                    <div className="flex items-start gap-3 min-w-0 flex-1">
                                      <div
                                        className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-all"
                                        style={{
                                          border: isSelected
                                            ? `5px solid ${accent}`
                                            : `1.5px solid ${isDark ? "rgba(255,255,255,0.28)" : "#CBD5E1"}`,
                                          background: isSelected ? "#FFFFFF" : "transparent",
                                        }}
                                      />
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs sm:text-sm font-bold leading-snug" style={{ color: theme.textPrimary }}>
                                          {optionTitle}
                                        </p>
                                        <p className="text-[11px] mt-0.5 leading-snug" style={{ color: theme.textSecondary }}>
                                          {optionSub}
                                        </p>
                                      </div>
                                    </div>

                                    <span
                                      className="text-xs sm:text-sm font-extrabold shrink-0 pl-2"
                                      style={{ color: isSelected ? accent : theme.textPrimary }}
                                    >
                                      {payNowDisplay}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Escolha PIX vs Cartão quando pagamento é online */}
                          {paymentScope !== "local" && (
                            <div
                              className="pt-4 border-t space-y-3"
                              style={{ borderColor: isDark ? "rgba(255,255,255,0.07)" : "#F1F5F9" }}
                            >
                              <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                                Forma de pagamento online
                              </p>
                              <StripeLivePaymentSection
                                ref={stripePaymentRef}
                                publishableKey={(storeData as any)?.stripePublicKey}
                                stripeAccountId={(storeData as any)?.stripeAccountId}
                                amountBRL={amountPaid}
                                totalBRL={total}
                                amountDueBRL={amountDue}
                                paymentScopeLabel={
                                  paymentScope === "partial"
                                    ? `Entrada ${settings?.deposit_percentage || 50}%`
                                    : "Pagamento Total"
                                }
                                storeName={storeName}
                                storeLogoUrl={settings?.logo_url}
                                serviceName={allServicesLabel || selectedService?.name}
                                serviceDurationLabel={formatDuration(totalDurationMinutes)}
                                proName={proName}
                                dateLabel={
                                  selectedDate
                                    ? format(selectedDate, "dd 'de' MMMM", { locale: ptBR })
                                    : ""
                                }
                                timeLabel={selectedTime || ""}
                                accent={accent}
                                btnPrimaryText={theme.btnPrimaryText}
                                isDark={isDark}
                                cardBackground={cardBackground}
                                cardBorderColor={cardBorderColor}
                                textPrimary={theme.textPrimary}
                                textSecondary={theme.textSecondary}
                                selectedMethod={paymentMethod === "card" ? "card" : "pix"}
                                onPaymentMethodChange={(m) => setPaymentMethod(m)}
                              />
                            </div>
                          )}
                        </div>

                        {/* Mensagem de erro visível imediatamente no mobile */}
                        {errorMsg && (
                          <div
                            className="lg:hidden rounded-2xl border p-4 text-xs font-semibold flex items-start gap-2.5"
                            style={{
                              borderColor: "rgba(239, 68, 68, 0.35)",
                              background: "rgba(239, 68, 68, 0.08)",
                              color: "#EF4444",
                            }}
                          >
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{errorMsg}</span>
                          </div>
                        )}
                      </div>

                      {/* Coluna Lateral Fixa Apenas no Desktop (evita duplicação visual no celular) */}
                      <div className="hidden lg:block w-full">
                        <div
                          className="lg:sticky lg:top-24 rounded-[28px] border p-6 space-y-5"
                          style={{
                            background: cardBackground,
                            borderColor: cardBorderColor,
                            ...glassCardBackdrop,
                            boxShadow: cardShadowStyle,
                          }}
                        >
                          <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: theme.textMuted }}>
                            Resumo do valor
                          </p>

                          <div className="space-y-3 text-xs">
                            {selectedServicesList.map((svc: any, idx: number) => (
                              <div key={`${svc.id}-${idx}`} className="flex justify-between gap-3" style={{ color: theme.textSecondary }}>
                                <span className="truncate">{svc.name}</span>
                                <span className="font-semibold shrink-0" style={{ color: theme.textPrimary }}>{money(svc.price ?? 0)}</span>
                              </div>
                            ))}

                            {bookingMode === "home" && travelFee > 0 && (
                              <div className="flex justify-between" style={{ color: theme.textSecondary }}>
                                <span>
                                  Taxa de deslocamento
                                  {selectedPro && selectedPro !== "any" && (selectedPro as any).home_fee_type === "per_km" && homeLocationData?.distanceKm != null && (
                                    <span className="block text-[11px] opacity-60 font-normal">
                                      {homeLocationData.distanceKm.toFixed(1)} km × {money((selectedPro as any).home_fee_per_km || 0)}/km
                                    </span>
                                  )}
                                </span>
                                <span className="font-semibold" style={{ color: theme.textPrimary }}>{money(travelFee)}</span>
                              </div>
                            )}

                            {bookingMode === "home" && serviceHomeExtra > 0 && (
                              <div className="flex justify-between" style={{ color: theme.textSecondary }}>
                                <span>Adicional a domicílio</span>
                                <span className="font-semibold" style={{ color: theme.textPrimary }}>{money(serviceHomeExtra)}</span>
                              </div>
                            )}

                            <div
                              className="flex justify-between items-baseline font-extrabold text-base border-t pt-4"
                              style={{ borderColor: isDark ? "rgba(255,255,255,0.08)" : "#F1F5F9" }}
                            >
                              <span style={{ color: theme.textPrimary }}>
                                {paymentScope === "local" ? "Total no local" : "Pagar agora"}
                              </span>
                              <span style={{ color: accent, fontFamily: theme.fontSerif }}>
                                {paymentScope === "local" ? money(total) : money(amountPaid)}
                              </span>
                            </div>

                            {paymentScope === "partial" && (
                              <div className="flex justify-between text-xs" style={{ color: theme.textSecondary }}>
                                <span>Restante no local</span>
                                <span className="font-bold" style={{ color: theme.textPrimary }}>{money(amountDue)}</span>
                              </div>
                            )}
                          </div>

                          {errorMsg && (
                            <div
                              className="rounded-2xl border p-3.5 text-xs font-semibold flex items-start gap-2"
                              style={{
                                borderColor: "rgba(239, 68, 68, 0.35)",
                                background: "rgba(239, 68, 68, 0.08)",
                                color: "#EF4444",
                              }}
                            >
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{errorMsg}</span>
                            </div>
                          )}

                          <motion.button
                            whileHover={{ scale: 1.01 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={handleConfirm}
                            disabled={isProcessing}
                            className="w-full py-4 px-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg disabled:opacity-60"
                            style={{
                              background: theme.btnPrimaryBg || accent,
                              color: theme.btnPrimaryText,
                            }}
                          >
                            {isProcessing ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                <AnimatePresence mode="wait">
                                  <motion.span
                                    key={activeLoadingText}
                                    initial={{ opacity: 0, y: 4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -4 }}
                                    transition={{ duration: 0.22 }}
                                  >
                                    {activeLoadingText}
                                  </motion.span>
                                </AnimatePresence>
                              </>
                            ) : paymentScope === "local" ? (
                              <>
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Confirmar meu agendamento</span>
                              </>
                            ) : paymentMethod === "pix" ? (
                              <>
                                <ShieldCheck className="w-4 h-4" />
                                <span>Confirmar e pagar {money(amountPaid)}</span>
                              </>
                            ) : (
                              <>
                                <CreditCard className="w-4 h-4" />
                                <span>Continuar para pagamento • {money(amountPaid)}</span>
                              </>
                            )}
                          </motion.button>

                          <p className="text-[11px] text-center flex items-center justify-center gap-1.5" style={{ color: theme.textMuted }}>
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            <span>
                              {paymentScope === "local"
                                ? "Seu horário fica confirmado na hora"
                                : "Pagamento seguro pelo Mercado Pago"}
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* ───────────────── STEP 5: SUCCESS (CLEAN & ZERO-SCROLL) ───────────────── */}
                {step === 5 && bookingCode && (
                  <motion.div
                    key="s5"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="px-5 py-6 max-w-md mx-auto w-full text-center flex flex-col items-center justify-center"
                  >
                    {/* Compact Check Icon */}
                    <motion.div
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ type: "spring", damping: 14, stiffness: 220, delay: 0.05 }}
                      className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3.5 shadow-lg"
                      style={{
                        background: `${accent}18`,
                        border: `1.5px solid ${accent}60`,
                        color: accent,
                      }}
                    >
                      <CheckCircle2 className="w-7 h-7" />
                    </motion.div>

                    {/* Title */}
                    <div className="inline-block relative mb-3">
                      <h2
                        className="text-2xl sm:text-3xl font-black tracking-tight"
                        style={{ color: theme.textPrimary }}
                      >
                        Quase lá!
                      </h2>
                      <svg
                        viewBox="0 0 120 12"
                        fill="none"
                        className="w-20 sm:w-24 h-2 mx-auto mt-0.5"
                        aria-hidden="true"
                      >
                        <path
                          d="M4 8.5C34 2.5 86 2.5 116 7.5"
                          stroke={accent}
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>

                    <p
                      className="text-xs sm:text-sm font-medium leading-relaxed max-w-sm mx-auto mb-4"
                      style={{ color: theme.textSecondary }}
                    >
                      Clique no botão abaixo para enviar pelo{" "}
                      <strong className="font-extrabold" style={{ color: theme.textPrimary }}>
                        WhatsApp
                      </strong>{" "}
                      e finalizar seu agendamento.
                    </p>

                    {/* Clean Liquid Glass Summary Card */}
                    <div
                      className="w-full rounded-[24px] border px-4 py-3.5 mb-4 text-left"
                      style={{
                        borderColor: cardBorderColor,
                        background: cardBackground,
                        ...glassCardBackdrop,
                        boxShadow: cardShadowStyle,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: cardBorderColor }}>
                        <span className="font-bold text-sm truncate" style={{ color: theme.textPrimary }}>
                          {allServicesLabel || selectedService?.name}
                        </span>
                        <span
                          className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md shrink-0"
                          style={{ background: `${accent}15`, color: accent }}
                        >
                          #{bookingCode}
                        </span>
                      </div>

                      <div className="pt-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium truncate" style={{ color: theme.textSecondary }}>
                          {selectedDate ? format(selectedDate, "dd 'de' MMM", { locale: ptBR }) : ""} às{" "}
                          <strong style={{ color: theme.textPrimary }}>
                            {sequentialSchedule ? `${sequentialSchedule.startTime}–${sequentialSchedule.endTime}` : selectedTime}
                          </strong>
                          {proName ? ` • ${proName}` : ""}
                        </span>
                        <span className="font-bold shrink-0" style={{ color: theme.textPrimary }}>
                          {money(total)}
                        </span>
                      </div>
                    </div>

                    {/* Mensagem Clean de Obrigatoriedade */}
                    <div
                      className="w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl mt-1 mb-4 border text-xs font-semibold text-center leading-snug"
                      style={{
                        background: `${accent}0d`,
                        borderColor: `${accent}25`,
                        color: accent,
                      }}
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                      <span>
                        <strong className="font-extrabold" style={{ color: accent }}>
                          Obrigatório:
                        </strong>{" "}
                        <span style={{ color: accent }}>
                          Confirme seu agendamento clicando abaixo:
                        </span>
                      </span>
                    </div>

                    {/* Hero Animated WhatsApp Button */}
                    <motion.a
                      animate={{
                        scale: [1, 1.028, 1],
                        boxShadow: [
                          `0 8px 22px -4px ${accent}50, 0 0 0 0px ${accent}40`,
                          `0 14px 30px -4px ${accent}75, 0 0 0 7px ${accent}00`,
                          `0 8px 22px -4px ${accent}50, 0 0 0 0px ${accent}00`,
                        ],
                      }}
                      transition={{
                        duration: 2.2,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.97 }}
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="relative overflow-hidden flex items-center justify-center gap-3.5 w-full py-4 px-6 rounded-full font-extrabold text-sm sm:text-base shadow-lg cursor-pointer"
                      style={{
                        background: theme.btnPrimaryBg || accent,
                        color: theme.btnPrimaryText,
                      }}
                    >
                      <motion.span
                        aria-hidden="true"
                        animate={{ x: ["-140%", "240%"] }}
                        transition={{
                          duration: 2.6,
                          repeat: Infinity,
                          repeatDelay: 1.1,
                          ease: "easeInOut",
                        }}
                        className="pointer-events-none absolute inset-y-0 w-1/3 -skew-x-12"
                        style={{
                          background:
                            "linear-gradient(90deg, transparent, rgba(255,255,255,0.28), transparent)",
                        }}
                      />
                      <WhatsAppIcon />
                      <span
                        className="h-5 w-[1.5px] rounded-full opacity-35"
                        style={{ background: theme.btnPrimaryText }}
                      />
                      <span>Concluir Agendamento</span>
                      <motion.span
                        animate={{ x: [0, 4, 0] }}
                        transition={{
                          duration: 1.4,
                          repeat: Infinity,
                          ease: "easeInOut",
                        }}
                        className="inline-flex items-center"
                      >
                        <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                      </motion.span>
                    </motion.a>

                    <p className="text-[11px] mt-2.5 font-medium" style={{ color: theme.textMuted }}>
                      Ao abrir o WhatsApp, toque em <strong style={{ color: theme.textSecondary }}>Enviar</strong>.
                    </p>

                    {/* Discreet Secondary Links */}
                    <div className="mt-6 flex items-center justify-center gap-4 text-xs font-medium">
                      <a
                        href={getTenantPortalUrl(slug || "", tenant?.isDemo)}
                        className="hover:underline transition-opacity opacity-80 hover:opacity-100 cursor-pointer"
                        style={{ color: theme.textSecondary }}
                      >
                        Meus agendamentos
                      </a>
                      <span className="opacity-30" style={{ color: theme.textMuted }}>
                        •
                      </span>
                      <button
                        type="button"
                        onClick={resetAll}
                        className="hover:underline transition-opacity opacity-80 hover:opacity-100 cursor-pointer"
                        style={{ color: theme.textSecondary }}
                      >
                        Novo agendamento
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Footer */}
              {step < 5 && (
                <div className="w-full mt-10 pb-8 flex flex-col items-center justify-center text-center opacity-60">
                  <Sparkles className="w-3.5 h-3.5 mb-1.5" style={{ color: theme.textSecondary }} />
                  <p className="text-[9px] uppercase tracking-[0.2em] font-bold" style={{ color: theme.textSecondary }}>
                    Powered by RAFFROS
                  </p>
                  <p className="text-[8px] mt-1 font-medium" style={{ color: theme.textMuted }}>
                    Tecnologia em agendamentos
                  </p>
                </div>
              )}
            </div>

            {/* ── MOBILE FLOATING GLASSMORPHISM DOCK (Step 4) ── */}
            {step === 4 && (
              <div
                className="lg:hidden fixed inset-x-3 z-40 rounded-[30px] px-4 py-3"
                style={{
                  bottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))",
                  background: isDark
                    ? `color-mix(in srgb, ${theme.sidebarBg || "#141418"} 78%, transparent)`
                    : `color-mix(in srgb, ${theme.cardBg || "#FFFFFF"} 80%, transparent)`,
                  backdropFilter: isDark
                    ? "saturate(210%) blur(32px) brightness(1.10)"
                    : "saturate(195%) blur(28px) brightness(1.06)",
                  WebkitBackdropFilter: isDark
                    ? "saturate(210%) blur(32px) brightness(1.10)"
                    : "saturate(195%) blur(28px) brightness(1.06)",
                  border: `1px solid ${isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.08)"}`,
                  boxShadow: isDark
                    ? "inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 20px 44px -10px rgba(0, 0, 0, 0.65)"
                    : "inset 0 0 0 1px rgba(255, 255, 255, 0.88), inset 0 1.5px 1px rgba(255, 255, 255, 1), 0 18px 40px -10px rgba(15, 23, 42, 0.14)",
                }}
              >
                <div className="max-w-xl mx-auto space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                        {paymentScope === "local" ? "Pagar no salão:" : "Pagar agora:"}
                      </span>
                      <span className="text-base font-black leading-none" style={{ color: accent }}>
                        {paymentScope === "local" ? money(total) : money(amountPaid)}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium truncate" style={{ color: theme.textMuted }}>
                      {paymentScope === "partial"
                        ? `Restante no local: ${money(amountDue)}`
                        : paymentScope === "local"
                          ? "Nada a pagar agora"
                          : "Valor total quitado"}
                    </span>
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    onClick={handleConfirm}
                    disabled={isProcessing}
                    className="w-full h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg disabled:opacity-60"
                    style={{
                      background: theme.btnPrimaryBg || accent,
                      color: theme.btnPrimaryText,
                      boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 10px 24px -6px ${accent}55`,
                    }}
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <AnimatePresence mode="wait">
                          <motion.span
                            key={activeLoadingText}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.22 }}
                          >
                            {activeLoadingText}
                          </motion.span>
                        </AnimatePresence>
                      </>
                    ) : paymentScope === "local" ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirmar meu agendamento</span>
                      </>
                    ) : paymentMethod === "pix" ? (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Confirmar e pagar {money(amountPaid)}</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>Continuar para pagamento • {money(amountPaid)}</span>
                      </>
                    )}
                  </motion.button>
                </div>
              </div>
            )}


          </main>
        </div>
      </div>

      {/* ── MODAL / POPUP MINIMALISTA: INCLUIR OUTRO SERVIÇO (COM MINIATURAS) ── */}
      <AnimatePresence>
        {showAddServicePicker && step === 4 && allowMultipleServices && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6 overscroll-none">
            {/* Backdrop suave */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowAddServicePicker(false);
                setAddServiceFeedback(null);
              }}
              className="absolute inset-0 backdrop-blur-md touch-none"
              style={{ background: modalScrimBg }}
            />

            {/* Bottom Sheet no Celular / Modal Centralizado no Desktop (Liquid Glass) */}
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 40, scale: 0.98 }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full sm:max-w-lg rounded-t-[30px] sm:rounded-[30px] overflow-hidden flex flex-col max-h-[84dvh] sm:max-h-[80vh]"
              style={glassSheetStyle}
            >
              {/* Alça superior no mobile */}
              <div
                className="w-10 h-1 rounded-full mx-auto mt-3.5 sm:hidden shrink-0"
                style={{ background: isDark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.12)" }}
              />

              {/* Cabeçalho */}
              <div
                className="px-6 pt-5 pb-4 border-b flex items-start justify-between gap-4 shrink-0"
                style={{ borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15, 23, 42, 0.06)" }}
              >
                <div>
                  <h3
                    className="text-lg sm:text-xl font-extrabold tracking-tight"
                    style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}
                  >
                    Incluir outro serviço
                  </h3>
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: theme.textSecondary }}>
                    Realizado logo em seguida com <strong style={{ color: theme.textPrimary }}>{proName}</strong>, no mesmo agendamento.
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
                  style={{
                    color: theme.textSecondary,
                  }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Busca opcional apenas para catálogos maiores */}
              {totalExtraCatalogCount > 6 && (
                <div className="px-6 pt-4 shrink-0">
                  <div className="relative">
                    <Search
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: theme.textMuted }}
                    />
                    <input
                      type="text"
                      value={addServiceSearch}
                      onChange={(e) => setAddServiceSearch(e.target.value)}
                      placeholder="Buscar serviço..."
                      className="w-full h-11 rounded-2xl border pl-10 pr-4 text-xs sm:text-sm font-medium focus:outline-none"
                      style={{
                        background: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                        borderColor: cardBorderColor,
                        color: theme.textPrimary,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Aviso amigável caso o cliente toque em um serviço que não cabe no horário */}
              {addServiceFeedback && (
                <div className="px-6 pt-3.5 shrink-0">
                  <div
                    className="rounded-2xl border p-3.5 text-xs font-medium space-y-2"
                    style={{
                      borderColor: "rgba(239, 68, 68, 0.3)",
                      background: "rgba(239, 68, 68, 0.07)",
                      color: "#EF4444",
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
                      style={{ color: "#EF4444" }}
                    >
                      Escolher outro horário
                    </button>
                  </div>
                </div>
              )}

              {/* Lista de Serviços com Miniatura */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-4 space-y-3">
                {candidateAdditionalServices.length === 0 ? (
                  <p className="text-xs py-8 text-center font-medium" style={{ color: theme.textMuted }}>
                    Nenhum serviço encontrado.
                  </p>
                ) : (
                  candidateAdditionalServices.map(({ service: cand, isAdded, validation }) => {
                    const fits = validation.valid;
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
                        className="w-full rounded-2xl border p-3 flex items-center justify-between gap-3.5 text-left transition-all cursor-pointer"
                        style={{
                          borderColor: isAdded ? accent : cardBorderColor,
                          background: isAdded
                            ? `${accent}${isDark ? "12" : "08"}`
                            : isDark
                              ? "rgba(255,255,255,0.02)"
                              : "#FFFFFF",
                          opacity: isAdded || fits ? 1 : 0.58,
                        }}
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          {/* Imagem pequena do serviço */}
                          <div
                            className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center"
                            style={{
                              background: `${accent}14`,
                              border: `1px solid ${isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)"}`,
                            }}
                          >
                            {cand.photo_url ? (
                              <img
                                src={cand.photo_url}
                                alt={cand.name}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <Scissors className="w-5 h-5 opacity-75" style={{ color: accent }} />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold truncate" style={{ color: theme.textPrimary }}>
                              {cand.name}
                            </p>
                            <p className="text-xs font-medium mt-0.5" style={{ color: theme.textSecondary }}>
                              {formatDuration(cand.duration_minutes)} ·{" "}
                              <strong style={{ color: theme.textPrimary }}>{money(cand.price)}</strong>
                            </p>
                            {!isAdded && !fits && (
                              <p className="text-[11px] font-medium mt-0.5" style={{ color: theme.textMuted }}>
                                Não cabe neste horário
                              </p>
                            )}
                          </div>
                        </div>

                        <span
                          className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 inline-flex items-center gap-1 transition-all"
                          style={{
                            background: isAdded
                              ? accent
                              : fits
                                ? `${accent}16`
                                : isDark
                                  ? "rgba(255,255,255,0.06)"
                                  : "#F1F5F9",
                            color: isAdded
                              ? theme.btnPrimaryText
                              : fits
                                ? accent
                                : theme.textMuted,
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

              {/* Rodapé com Resumo Vivo + Botão Concluir */}
              <div
                className="px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 border-t flex items-center justify-between gap-4 shrink-0"
                style={{
                  borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)",
                  background: isDark ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.45)",
                }}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium truncate" style={{ color: theme.textSecondary }}>
                    {selectedServicesList.length} {selectedServicesList.length === 1 ? "serviço" : "serviços"} · {formatDuration(totalDurationMinutes)}
                  </p>
                  <p className="text-sm sm:text-base font-extrabold leading-tight mt-0.5" style={{ color: theme.textPrimary }}>
                    {money(total)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowAddServicePicker(false);
                    setAddServiceFeedback(null);
                  }}
                  className="px-6 py-3 rounded-full text-xs sm:text-sm font-bold transition-opacity hover:opacity-90 cursor-pointer shrink-0"
                  style={{
                    background: theme.btnPrimaryBg || accent,
                    color: theme.btnPrimaryText,
                  }}
                >
                  Concluir
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── STORE INFO MODAL ── */}
      <AnimatePresence>
        {showInfoModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowInfoModal(false)}
              className="absolute inset-0 backdrop-blur-md"
              style={{ background: modalScrimBg }}
            />
            {/* Modal */}
            <motion.div
              initial={{ opacity: 0, y: "100%" }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="relative w-full max-w-md rounded-t-[30px] sm:rounded-[30px] overflow-hidden flex flex-col max-h-[85vh]"
              style={glassSheetStyle}
            >
              {/* Drag handle line */}
              <div className="w-12 h-1.5 rounded-full bg-black/10 mx-auto mt-4 sm:hidden" style={{ background: isDark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.1)" }} />

              {/* Header */}
              <div className="flex items-center justify-between px-7 pt-4 pb-4">
                <h3 className="text-xl font-black tracking-tight" style={{ color: theme.textPrimary, fontFamily: theme.fontSerif }}>
                  Informações
                </h3>
                <button
                  type="button"
                  onClick={() => setShowInfoModal(false)}
                  aria-label="Fechar"
                  className="p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                  style={{ color: theme.textSecondary }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto px-7 pb-8">
                <div
                  className="flex flex-col rounded-3xl border"
                  style={{
                    borderColor: cardBorderColor,
                    background: isDark ? "rgba(255,255,255,0.04)" : "rgba(248, 250, 252, 0.72)",
                  }}
                >

                  {/* 1. Address */}
                  {hasLocationInfo && (
                    <div className="p-5 border-b flex items-start gap-4" style={{ borderColor: cardBorderColor }}>
                      <MapPin className="w-5 h-5 shrink-0 mt-0.5" style={{ color: theme.textSecondary }} />
                      <div>
                        <p className="text-[13px] font-medium leading-relaxed" style={{ color: theme.textPrimary }}>
                          {storeAddress}
                        </p>
                        <button
                          onClick={() => {
                            setShowInfoModal(false);
                            setShowMapModal(true);
                            if (geoStatus === "idle") requestLocation();
                          }}
                          className="text-[11px] font-bold underline mt-1.5 inline-block cursor-pointer active:opacity-70"
                          style={{ color: accent }}
                        >
                          Ver no mapa
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 2. Business Hours */}
                  {displayBusinessHoursList && displayBusinessHoursList.length > 0 && (
                    <div className="p-5 border-b flex items-start gap-4" style={{ borderColor: cardBorderColor }}>
                      <Clock className="w-5 h-5 shrink-0 mt-0.5" style={{ color: theme.textSecondary }} />
                      <div className="text-[13px] font-medium space-y-2 w-full pr-2">
                        {["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"].map((dayName, idx) => {
                          const day = displayBusinessHoursList.find((h: any) => h.weekday === idx);
                          if (!day) return null;
                          return (
                            <div key={idx} className="flex justify-between items-center w-full">
                              <span style={{ color: theme.textSecondary }}>{dayName}:</span>
                              <span style={{ color: theme.textPrimary }}>
                                {day.is_open ? `${day.open_time.slice(0, 5)} às ${day.close_time.slice(0, 5)}` : "Fechado"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3. Contact (Phone + Insta) */}
                  {(storePhone || storeInsta) && (
                    <div className="p-5 flex flex-col gap-4">
                      {storePhone && (
                        <div className="flex items-center gap-4">
                          <WhatsAppIcon style={{ color: theme.textSecondary }} className="w-5 h-5" />
                          <a
                            href={`https://wa.me/${onlyDigits(storePhone)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[13px] font-medium transition-opacity hover:opacity-80"
                            style={{ color: theme.textPrimary }}
                          >
                            {storePhone}
                          </a>
                        </div>
                      )}
                      {storeInsta && (
                        <div className="flex items-center gap-4">
                          <InstagramIcon style={{ color: theme.textSecondary }} className="w-5 h-5" />
                          <a
                            href={`https://instagram.com/${storeInsta}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[13px] font-medium transition-opacity hover:opacity-80"
                            style={{ color: theme.textPrimary }}
                          >
                            @{storeInsta}
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </>
  );
}

