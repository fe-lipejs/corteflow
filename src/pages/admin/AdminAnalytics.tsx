import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Activity,
  Users,
  Eye,
  MousePointerClick,
  TrendingUp,
  Smartphone,
  Monitor,
  Tablet,
  RefreshCw,
  ArrowUpRight,
  Search,
  Globe,
  Sparkles,
  Clock,
  Download,
  Flame,
  AlertTriangle,
  Layers,
  BarChart3,
  Target,
  Trash2,
  CheckCircle2,
  MessageSquare,
} from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';

interface AnalyticsEvent {
  id: string;
  session_id: string;
  visitor_id: string;
  event_type: string;
  event_name: string;
  source: string | null;
  page_path: string;
  page_title: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  screen_resolution: string | null;
  step_name: string | null;
  duration_ms: number | null;
  element_id: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
}

const LANDING_SECTIONS = [
  { key: 'hero', pos: '1', label: '1. Hero (1ª Tela & Mockup)' },
  { key: 'dor', pos: '2', label: '2. Dor Espelhada (Você se reconhece?)' },
  { key: 'como_funciona', pos: '3', label: '3. Como Funciona (3 Passos)' },
  { key: 'comparacao', pos: '4', label: '4. Comparação WhatsApp vs RAFFROS' },
  { key: 'painel', pos: '5', label: '5. Painel & Caixa sem Caderno' },
  { key: 'vitrine', pos: '6', label: '6. Vitrine de Telas Reais' },
  { key: 'oferta', pos: '7', label: '7. Oferta R$ 17,90 & 7 Dias Grátis' },
  { key: 'faq', pos: '8', label: '8. Dúvidas Frequentes (FAQ)' },
  { key: 'cta_final', pos: '9', label: '9. Chamada Final' },
] as const;

const SECTION_LABEL_MAP: Record<string, string> = Object.fromEntries(
  LANDING_SECTIONS.map((s) => [s.key, s.label])
);

const ELEMENT_FRIENDLY_LABELS: Record<string, string> = {
  hero_primary_cta: 'Hero · Quero minha prévia grátis',
  mobile_sticky_cta: 'Barra Fixa Celular · Quero minha prévia grátis',
  header_top_cta: 'Topo · Testar grátis',
  problem_closing_cta: 'Seção Dor · Quero minha prévia grátis',
  comparison_cta: 'Comparação · Quero minha prévia grátis',
  pricing_offer_cta: 'Oferta R$ 17,90 · Montar minha prévia grátis',
  final_section_cta: 'CTA Final · Quero minha prévia grátis',
  demo_modal_cta: 'Modal Demo · Quero minha prévia grátis',
  footer_cta: 'Rodapé · Quero minha prévia grátis',
  hero_demo_btn: 'Hero · Ver na prática (Demonstração)',
  header_login_btn: 'Topo · Botão Entrar',
  form_submit_lead: 'Formulário · Pedido de Prévia Enviado',
  success_modal_whatsapp: 'Tela Sucesso · Chamar no WhatsApp agora',
  footer_whatsapp: 'Rodapé · Falar no WhatsApp',
};

function resolveTrafficOrigin(e: AnalyticsEvent): string {
  const metaOrigin = e.metadata?.traffic_origin;
  if (typeof metaOrigin === 'string' && metaOrigin.trim()) {
    return metaOrigin.trim();
  }
  const utm = (e.utm_source || '').toLowerCase();
  const ref = (e.referrer || '').toLowerCase();
  const brw = (e.browser || '').toLowerCase();

  if (utm === 'ig' || utm.includes('instagram') || ref.includes('instagram') || brw.includes('instagram')) {
    return 'Instagram';
  }
  if (utm === 'wa' || utm.includes('whatsapp') || ref.includes('whatsapp') || ref.includes('wa.me') || brw.includes('whatsapp')) {
    return 'WhatsApp';
  }
  if (utm === 'fb' || utm.includes('facebook') || utm.includes('meta') || ref.includes('facebook') || brw.includes('facebook')) {
    return 'Facebook / Meta';
  }
  if (utm === 'tt' || utm.includes('tiktok') || ref.includes('tiktok') || brw.includes('tiktok')) {
    return 'TikTok';
  }
  if (utm.includes('google') || ref.includes('google')) {
    return 'Google';
  }
  if (utm && utm !== 'direct' && utm !== 'direto') {
    return e.utm_source || 'Outros';
  }
  if (ref && ref !== 'direto' && ref !== 'localhost' && ref !== '127.0.0.1') {
    return e.referrer || 'Outros';
  }
  return 'Direto';
}

function formatSeconds(sec: number): string {
  if (!sec || sec <= 0) return '0s';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export default function AdminAnalytics() {
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [landingLeadsCount, setLandingLeadsCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [timeRange, setTimeRange] = useState<'today' | '24h' | '7d' | '30d' | 'all'>('7d');
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'mobile' | 'desktop'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'page_view' | 'conversion' | 'attention'>('all');
  const [isLive] = useState(true);
  const [activeVisitTab, setActiveVisitTab] = useState<'hora' | 'dia'>('hora');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  const getStartIso = (range: typeof timeRange): string | null => {
    const now = new Date();
    if (range === 'today') {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    }
    if (range === '24h') {
      return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    }
    if (range === '7d') {
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    }
    if (range === '30d') {
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    }
    return null;
  };

  const fetchAnalytics = async () => {
    try {
      setLoading(true);
      const startIso = getStartIso(timeRange);

      let query = supabase
        .from('analytics_events')
        .select('*')
        .is('tenant_id', null)
        .order('created_at', { ascending: false });

      let leadsQuery = supabase
        .from('cliente_captacao')
        .select('id', { count: 'exact', head: true })
        .or('source_type.eq.landing_preview,channel.ilike.%Prévia%');

      if (startIso) {
        query = query.gte('created_at', startIso);
        leadsQuery = leadsQuery.gte('created_at', startIso);
      }

      const [{ data, error }, { count: leadsCount }] = await Promise.all([
        query.limit(4000),
        leadsQuery,
      ]);

      if (error) throw error;
      setEvents((data as AnalyticsEvent[]) || []);
      setLandingLeadsCount(leadsCount || 0);
    } catch (err) {
      console.error('Error fetching analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
    setCurrentPage(1);
  }, [timeRange]);

  useEffect(() => {
    if (!isLive) return;

    const channel = supabase
      .channel('public:marketing_analytics_live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'analytics_events' },
        (payload) => {
          const newEvent = payload.new as AnalyticsEvent;
          if ((newEvent as any).tenant_id) return;
          setEvents((prev) => [newEvent, ...prev.slice(0, 3999)]);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'cliente_captacao' },
        (payload) => {
          const newLead = payload.new as any;
          if (newLead?.source_type === 'landing_preview') {
            setLandingLeadsCount((c) => c + 1);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isLive]);

  const handleResetAnalytics = async () => {
    const confirmed = window.confirm(
      'Tem certeza que deseja ZERAR todos os eventos de analytics da Landing Page e começar a contar do zero agora?'
    );
    if (!confirmed) return;

    try {
      setResetting(true);
      const { error } = await (supabase as any).rpc('reset_marketing_analytics');
      if (error) throw error;
      setEvents([]);
      toast.success('Analytics da Landing Page zerado! Registrando novos acessos a partir de agora.');
    } catch (err: any) {
      console.error('Erro ao zerar analytics:', err);
      toast.error('Erro ao zerar analytics: ' + (err.message || ''));
    } finally {
      setResetting(false);
    }
  };

  // Filtragem por dispositivo (apenas eventos reais da Landing Page)
  const scopedEvents = useMemo(() => {
    return events.filter((e) => {
      if (e.page_path?.startsWith('/platform')) return false;
      if (deviceFilter === 'all') return true;
      const dev = e.device_type || 'desktop';
      return dev === deviceFilter;
    });
  }, [events, deviceFilter]);

  // Agrupamento real por sessão
  const sessionStats = useMemo(() => {
    const map = new Map<
      string,
      {
        sessionId: string;
        visitorId: string;
        device: string;
        browser: string;
        origin: string;
        campaign: string | null;
        createdAt: string;
        maxSeconds: number;
        maxScroll: number;
        exitSection: string;
        sectionTimes: Record<string, number>;
        viewedSections: Set<string>;
        openedForm: boolean;
        reachedStep2: boolean;
        reachedStep3: boolean;
        submittedLead: boolean;
        abandonedStep: number | null;
      }
    >();

    // Percorre do mais antigo para o mais recente para consolidar estado final da sessão
    const chronological = [...scopedEvents].reverse();

    for (const e of chronological) {
      const sid = e.session_id || e.visitor_id || e.id;
      let s = map.get(sid);
      if (!s) {
        s = {
          sessionId: sid,
          visitorId: e.visitor_id || sid,
          device: e.device_type || 'desktop',
          browser: e.browser || 'Outro',
          origin: resolveTrafficOrigin(e),
          campaign: e.utm_campaign || null,
          createdAt: e.created_at,
          maxSeconds: 0,
          maxScroll: 0,
          exitSection: 'hero',
          sectionTimes: {},
          viewedSections: new Set(['hero']),
          openedForm: false,
          reachedStep2: false,
          reachedStep3: false,
          submittedLead: false,
          abandonedStep: null,
        };
        map.set(sid, s);
      }

      if (s.origin === 'Direto') {
        const candidateOrigin = resolveTrafficOrigin(e);
        if (candidateOrigin !== 'Direto') s.origin = candidateOrigin;
      }
      if (!s.campaign && e.utm_campaign) {
        s.campaign = e.utm_campaign;
      }

      if (e.event_name === 'section_view') {
        const sec = e.step_name || e.metadata?.section;
        if (sec) {
          s.viewedSections.add(sec);
          s.exitSection = sec;
        }
      }

      if (e.event_name.startsWith('dwell_')) {
        const secNum = Number(e.metadata?.active_seconds || 0);
        if (secNum > s.maxSeconds) s.maxSeconds = secNum;
        if (e.metadata?.current_section) s.exitSection = e.metadata.current_section;
      }

      if (e.event_name.startsWith('scroll_depth_')) {
        const depth = Number(e.metadata?.depth_percent || 0);
        if (depth > s.maxScroll) s.maxScroll = depth;
      }

      if (e.event_name === 'session_exit') {
        const totalSec = Number(e.metadata?.total_seconds || (e.duration_ms ? e.duration_ms / 1000 : 0));
        if (totalSec > s.maxSeconds) s.maxSeconds = totalSec;
        const maxScr = Number(e.metadata?.max_scroll || 0);
        if (maxScr > s.maxScroll) s.maxScroll = maxScr;
        if (e.metadata?.exit_section) s.exitSection = e.metadata.exit_section;
        if (e.metadata?.section_breakdown && typeof e.metadata.section_breakdown === 'object') {
          s.sectionTimes = e.metadata.section_breakdown;
          Object.keys(e.metadata.section_breakdown).forEach((k) => s!.viewedSections.add(k));
        }
      }

      if (e.event_name === 'landing_preview_form_start') {
        s.openedForm = true;
      }
      if (e.event_name === 'landing_preview_step_2') {
        s.openedForm = true;
        s.reachedStep2 = true;
      }
      if (e.event_name === 'landing_preview_step_3') {
        s.openedForm = true;
        s.reachedStep2 = true;
        s.reachedStep3 = true;
      }
      if (e.event_name === 'landing_preview_lead_submitted') {
        s.openedForm = true;
        s.reachedStep2 = true;
        s.reachedStep3 = true;
        s.submittedLead = true;
        s.abandonedStep = null;
      }
      if (e.event_name === 'landing_preview_form_abandon' && !s.submittedLead) {
        s.abandonedStep = Number(e.metadata?.abandoned_at_step || 1);
      }
    }

    return Array.from(map.values());
  }, [scopedEvents]);

  // ── KPIs Reais (Zero dados falsos) ─────────────────────────────────────────
  const totalSessions = sessionStats.length;
  const uniqueVisitors = useMemo(
    () => new Set(sessionStats.map((s) => s.visitorId)).size,
    [sessionStats]
  );
  const totalPageViews = useMemo(
    () =>
      scopedEvents.filter(
        (e) => e.event_name === 'landing_view_content' || e.event_name === 'view_page'
      ).length || totalSessions,
    [scopedEvents, totalSessions]
  );

  const formOpenSessions = useMemo(
    () => sessionStats.filter((s) => s.openedForm).length,
    [sessionStats]
  );
  const submittedLeadSessions = useMemo(
    () => Math.max(sessionStats.filter((s) => s.submittedLead).length, deviceFilter === 'all' ? landingLeadsCount : 0),
    [sessionStats, landingLeadsCount, deviceFilter]
  );

  const formOpenRate = totalSessions > 0 ? ((formOpenSessions / totalSessions) * 100).toFixed(1) : '0.0';
  const leadConversionRate = totalSessions > 0 ? ((submittedLeadSessions / totalSessions) * 100).toFixed(1) : '0.0';

  const avgActiveSeconds = useMemo(() => {
    const withTime = sessionStats.filter((s) => s.maxSeconds > 0);
    if (withTime.length === 0) return 0;
    const sum = withTime.reduce((acc, s) => acc + s.maxSeconds, 0);
    return Math.round(sum / withTime.length);
  }, [sessionStats]);

  const stayed5sCount = useMemo(
    () => sessionStats.filter((s) => s.maxSeconds >= 5).length,
    [sessionStats]
  );
  const stayed5sPct = totalSessions > 0 ? Math.round((stayed5sCount / totalSessions) * 100) : 0;

  const avgScrollDepth = useMemo(() => {
    if (sessionStats.length === 0) return 0;
    const sum = sessionStats.reduce((acc, s) => acc + s.maxScroll, 0);
    return Math.round(sum / sessionStats.length);
  }, [sessionStats]);

  // ── Origens Reais de Tráfego (Instagram, WhatsApp, Meta, TikTok, Google, Direto) ──
  const originBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    sessionStats.forEach((s) => {
      counts[s.origin] = (counts[s.origin] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([origin, count]) => ({
        origin,
        count,
        pct: totalSessions > 0 ? Math.round((count / totalSessions) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [sessionStats, totalSessions]);

  const utmCampaignBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    sessionStats.forEach((s) => {
      if (s.campaign && s.campaign !== 'none') {
        counts[s.campaign] = (counts[s.campaign] || 0) + 1;
      }
    });
    return Object.entries(counts)
      .map(([campaign, count]) => ({ campaign, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [sessionStats]);

  // ── Funil Completo da Nova Landing Page + Formulário Multi-Step ──
  const funnelSteps = useMemo(() => {
    const scrolled = sessionStats.filter((s) => s.maxScroll >= 25 || s.viewedSections.size > 1).length;
    const step2 = sessionStats.filter((s) => s.reachedStep2).length;
    const step3 = sessionStats.filter((s) => s.reachedStep3).length;

    const raw = [
      { label: '1. Entraram na Landing Page', count: totalSessions },
      { label: '2. Ficaram mais de 5 segundos na página', count: stayed5sCount },
      { label: '3. Rolaram para ver o conteúdo / mockups', count: scrolled },
      { label: '4. Clicaram em "Quero minha prévia grátis"', count: formOpenSessions },
      { label: '5. Escolheram o segmento (avançaram ao Passo 2)', count: step2 },
      { label: '6. Informaram o nome do salão (avançaram ao Passo 3)', count: step3 },
      { label: '7. Enviaram o WhatsApp (Prévia Solicitada!)', count: submittedLeadSessions },
    ];

    let biggestDropIdx = -1;
    let biggestDropCount = 0;
    for (let i = 1; i < raw.length; i++) {
      const drop = Math.max(0, raw[i - 1].count - raw[i].count);
      if (drop > biggestDropCount) {
        biggestDropCount = drop;
        biggestDropIdx = i;
      }
    }

    return raw.map((item, idx) => {
      const pct = totalSessions > 0 ? Math.min(100, Math.round((item.count / totalSessions) * 100)) : 0;
      const prevCount = idx > 0 ? raw[idx - 1].count : item.count;
      const lostHere = idx > 0 ? Math.max(0, prevCount - item.count) : 0;
      return {
        ...item,
        pct,
        lostHere,
        isBiggestDrop: idx === biggestDropIdx && biggestDropCount > 0,
      };
    });
  }, [sessionStats, totalSessions, stayed5sCount, formOpenSessions, submittedLeadSessions]);

  // ── Onde Mais Clicam (Botões de CTA, Demo, Login e Dúvidas do FAQ) ──
  const topClickedElements = useMemo(() => {
    const counts = new Map<string, { id: string; label: string; count: number }>();

    scopedEvents.forEach((e) => {
      if (
        e.event_name === 'landing_preview_form_start' ||
        e.event_name === 'landing_element_click' ||
        e.event_name === 'landing_preview_whatsapp_click'
      ) {
        const elId = e.element_id || e.metadata?.trigger || e.event_name;
        const friendly =
          e.metadata?.label ||
          ELEMENT_FRIENDLY_LABELS[elId] ||
          elId;
        const curr = counts.get(elId) || { id: elId, label: friendly, count: 0 };
        curr.count += 1;
        counts.set(elId, curr);
      }
    });

    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [scopedEvents]);

  // ── Desempenho por Seção da Nova Landing Page (Alcance, Tempo Médio, Saídas/Desistências) ──
  const sectionPerformance = useMemo(() => {
    const nonConvertedSessions = sessionStats.filter((s) => !s.submittedLead);
    const nonConvertedTotal = nonConvertedSessions.length;

    return LANDING_SECTIONS.map((sec) => {
      const reachedCount = sessionStats.filter((s) => s.viewedSections.has(sec.key)).length;
      const reachPct = totalSessions > 0 ? Math.round((reachedCount / totalSessions) * 100) : 0;

      let totalSecInSection = 0;
      let sessionsWithTime = 0;
      sessionStats.forEach((s) => {
        const t = Number(s.sectionTimes?.[sec.key] || 0);
        if (t > 0) {
          totalSecInSection += t;
          sessionsWithTime += 1;
        }
      });
      const avgSec = sessionsWithTime > 0 ? Number((totalSecInSection / sessionsWithTime).toFixed(1)) : 0;

      const exitsHere = nonConvertedSessions.filter((s) => s.exitSection === sec.key).length;
      const exitPct = nonConvertedTotal > 0 ? Math.round((exitsHere / nonConvertedTotal) * 100) : 0;

      const sectionClicks = scopedEvents.filter(
        (e) =>
          (e.event_name === 'landing_preview_form_start' || e.event_name === 'landing_element_click') &&
          (e.step_name === sec.key ||
            (sec.key === 'hero' && (e.element_id === 'hero_primary_cta' || e.element_id === 'header_top_cta' || e.element_id === 'hero_demo_btn')) ||
            (sec.key === 'dor' && e.element_id === 'problem_closing_cta') ||
            (sec.key === 'comparacao' && e.element_id === 'comparison_cta') ||
            (sec.key === 'oferta' && e.element_id === 'pricing_offer_cta') ||
            (sec.key === 'cta_final' && e.element_id === 'final_section_cta'))
      ).length;

      return {
        ...sec,
        reachedCount,
        reachPct,
        avgSec,
        totalSecInSection,
        exitsHere,
        exitPct,
        sectionClicks,
      };
    });
  }, [sessionStats, totalSessions, scopedEvents]);

  // ── Distribuição Real de Tempo na Página ──
  const dwellDistribution = useMemo(() => {
    const buckets = [
      { label: '< 5s', min: 0, max: 4.99, count: 0, color: 'bg-rose-500' },
      { label: '5–15s', min: 5, max: 14.99, count: 0, color: 'bg-amber-500' },
      { label: '15–30s', min: 15, max: 29.99, count: 0, color: 'bg-cyan-500' },
      { label: '30–60s', min: 30, max: 59.99, count: 0, color: 'bg-emerald-400' },
      { label: '1–3min', min: 60, max: 179.99, count: 0, color: 'bg-emerald-500' },
      { label: '3min+', min: 180, max: Infinity, count: 0, color: 'bg-pink-500' },
    ];

    sessionStats.forEach((s) => {
      const t = s.maxSeconds;
      const b = buckets.find((bk) => t >= bk.min && t <= bk.max);
      if (b) b.count += 1;
    });

    return buckets.map((b) => ({
      ...b,
      pct: totalSessions > 0 ? Math.round((b.count / totalSessions) * 100) : 0,
    }));
  }, [sessionStats, totalSessions]);

  // ── Dispositivos & Navegadores Reais (inclui Instagram App) ──
  const deviceCounts = useMemo(() => {
    const acc = { mobile: 0, desktop: 0, tablet: 0 };
    sessionStats.forEach((s) => {
      const d = s.device as keyof typeof acc;
      if (acc[d] !== undefined) acc[d] += 1;
      else acc.desktop += 1;
    });
    return acc;
  }, [sessionStats]);

  const browserBreakdown = useMemo(() => {
    const acc: Record<string, number> = {};
    sessionStats.forEach((s) => {
      acc[s.browser] = (acc[s.browser] || 0) + 1;
    });
    return Object.entries(acc)
      .map(([browser, count]) => ({
        browser,
        count,
        pct: totalSessions > 0 ? Math.round((count / totalSessions) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [sessionStats, totalSessions]);

  // ── Gráfico Real por Hora / Últimos 7 Dias ──
  const visitChartBars = useMemo(() => {
    if (activeVisitTab === 'hora') {
      const slots = [
        { label: '00h', from: 0, to: 2, visits: 0, leads: 0 },
        { label: '03h', from: 3, to: 5, visits: 0, leads: 0 },
        { label: '06h', from: 6, to: 8, visits: 0, leads: 0 },
        { label: '09h', from: 9, to: 11, visits: 0, leads: 0 },
        { label: '12h', from: 12, to: 14, visits: 0, leads: 0 },
        { label: '15h', from: 15, to: 17, visits: 0, leads: 0 },
        { label: '18h', from: 18, to: 20, visits: 0, leads: 0 },
        { label: '21h', from: 21, to: 23, visits: 0, leads: 0 },
      ];
      sessionStats.forEach((s) => {
        const hr = new Date(s.createdAt).getHours();
        const slot = slots.find((sl) => hr >= sl.from && hr <= sl.to);
        if (slot) {
          slot.visits += 1;
          if (s.submittedLead) slot.leads += 1;
        }
      });
      return slots;
    }

    const days: Array<{ label: string; key: string; visits: number; leads: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      days.push({ label, key, visits: 0, leads: 0 });
    }
    sessionStats.forEach((s) => {
      const key = new Date(s.createdAt).toISOString().slice(0, 10);
      const day = days.find((d) => d.key === key);
      if (day) {
        day.visits += 1;
        if (s.submittedLead) day.leads += 1;
      }
    });
    return days;
  }, [sessionStats, activeVisitTab]);

  const maxChartVal = Math.max(1, ...visitChartBars.map((b) => b.visits));

  // ── Diagnóstico Automático Inteligente (baseado apenas nos dados reais) ──
  const smartInsights = useMemo(() => {
    if (totalSessions === 0) {
      return [
        {
          tone: 'emerald',
          text: 'Base limpa e pronta! Assim que os primeiros visitantes entrarem pelo Instagram, WhatsApp ou anúncios, você verá aqui o diagnóstico real de retenção, cliques e desistências.',
        },
      ];
    }

    const list: Array<{ tone: 'red' | 'amber' | 'emerald'; text: string }> = [];
    const topOrigin = originBreakdown[0];
    if (topOrigin) {
      list.push({
        tone: 'emerald',
        text: `Principal canal de aquisição agora: ${topOrigin.origin} (${topOrigin.count} ${topOrigin.count === 1 ? 'sessão' : 'sessões'} · ${topOrigin.pct}% do tráfego).`,
      });
    }

    const bouncePct = 100 - stayed5sPct;
    if (bouncePct >= 55 && totalSessions >= 3) {
      list.push({
        tone: 'red',
        text: `${bouncePct}% saíram antes de 5 segundos. Vale testar criativos de anúncio mais alinhados com a promessa da primeira dobra.`,
      });
    } else {
      list.push({
        tone: 'emerald',
        text: `${stayed5sPct}% dos visitantes permanecem mais de 5 segundos na página (tempo ativo médio: ${formatSeconds(avgActiveSeconds)}).`,
      });
    }

    const topExit = [...sectionPerformance]
      .filter((s) => s.exitsHere > 0)
      .sort((a, b) => b.exitsHere - a.exitsHere)[0];
    if (topExit) {
      list.push({
        tone: 'amber',
        text: `Ponto onde mais saem sem pedir prévia: "${topExit.label}" (${topExit.exitsHere} ${topExit.exitsHere === 1 ? 'saída' : 'saídas'} · ${topExit.exitPct}%).`,
      });
    }

    const abandonedInModal = sessionStats.filter((s) => s.abandonedStep !== null);
    if (abandonedInModal.length > 0) {
      const stepCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
      abandonedInModal.forEach((s) => {
        if (s.abandonedStep) stepCounts[s.abandonedStep] = (stepCounts[s.abandonedStep] || 0) + 1;
      });
      const worstStep = Object.entries(stepCounts).sort((a, b) => b[1] - a[1])[0];
      list.push({
        tone: 'amber',
        text: `${abandonedInModal.length} visitante(s) abriram o formulário e fecharam sem enviar (maior parada no Passo ${worstStep[0]}).`,
      });
    }

    return list;
  }, [totalSessions, originBreakdown, stayed5sPct, avgActiveSeconds, sectionPerformance, sessionStats]);

  // ── Tabela de Eventos Brutos ──
  const filteredEvents = useMemo(() => {
    return scopedEvents.filter((e) => {
      const q = searchTerm.toLowerCase();
      const matchesSearch =
        !q ||
        e.event_name.toLowerCase().includes(q) ||
        (e.element_id && e.element_id.toLowerCase().includes(q)) ||
        resolveTrafficOrigin(e).toLowerCase().includes(q) ||
        (e.browser && e.browser.toLowerCase().includes(q)) ||
        (e.os && e.os.toLowerCase().includes(q)) ||
        (e.metadata && JSON.stringify(e.metadata).toLowerCase().includes(q));

      let matchesCat = true;
      if (selectedCategory === 'page_view') {
        matchesCat = e.event_name === 'landing_view_content' || e.event_name === 'view_page' || e.event_name === 'section_view';
      } else if (selectedCategory === 'conversion') {
        matchesCat =
          e.event_type === 'conversion' ||
          e.event_name.includes('preview') ||
          e.event_name === 'landing_element_click';
      } else if (selectedCategory === 'attention') {
        matchesCat =
          e.event_name.startsWith('dwell_') ||
          e.event_name.startsWith('scroll_depth_') ||
          e.event_name === 'session_exit';
      }

      return matchesSearch && matchesCat;
    });
  }, [scopedEvents, searchTerm, selectedCategory]);

  const exportToCSV = () => {
    const headers = ['Data/Hora', 'Origem', 'Campanha UTM', 'Evento', 'Elemento/Secao', 'Dispositivo', 'SO', 'Navegador', 'Metadata'];
    const rows = filteredEvents.map((e) => [
      new Date(e.created_at).toLocaleString('pt-BR'),
      resolveTrafficOrigin(e),
      e.utm_campaign || '',
      e.event_name,
      e.element_id || e.step_name || '',
      e.device_type || 'desktop',
      e.os || '',
      e.browser || '',
      JSON.stringify(e.metadata || {}),
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `raffros_landing_analytics_${timeRange}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getDeviceIcon = (dev: string | null) => {
    if (dev === 'mobile') return <Smartphone className="w-3.5 h-3.5 text-emerald-400" />;
    if (dev === 'tablet') return <Tablet className="w-3.5 h-3.5 text-indigo-400" />;
    return <Monitor className="w-3.5 h-3.5 text-zinc-400" />;
  };

  return (
    <div className="space-y-7 min-h-screen pb-16 font-sans text-white">
      {/* ── TOP HEADER ── */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
              <Activity className="w-7 h-7 text-emerald-400 shrink-0" />
              <span>Analytics da Nova Landing Page</span>
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              100% DADOS REAIS · AO VIVO
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5">
            De onde vêm os visitantes (Instagram, WhatsApp, Ads), onde mais clicam, quanto tempo ficam em cada seção e onde desistem.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/platform/captacao"
            className="px-3.5 py-2 rounded-xl bg-[#FF1E8A]/15 border border-[#FF1E8A]/40 text-[#FF6EB4] hover:bg-[#FF1E8A]/25 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <Target className="w-4 h-4" />
            <span>Ver Leads da Prévia ({landingLeadsCount})</span>
          </Link>

          <div className="flex bg-[#0B0B0E] border border-white/10 p-1 rounded-xl items-center">
            {(['today', '24h', '7d', '30d', 'all'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setTimeRange(r)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  timeRange === r
                    ? 'bg-emerald-500 text-black font-bold'
                    : 'text-zinc-400 hover:text-white hover:bg-[#13131A]'
                }`}
              >
                {r === 'today' ? 'Hoje' : r === '24h' ? '24h' : r === '7d' ? '7d' : r === '30d' ? '30d' : 'Tudo'}
              </button>
            ))}
          </div>

          <button
            onClick={exportToCSV}
            className="p-2 px-3 rounded-xl bg-[#0B0B0E] border border-white/10 text-zinc-300 hover:text-white transition-all flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
            title="Exportar CSV"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>CSV</span>
          </button>

          <button
            onClick={handleResetAnalytics}
            disabled={resetting}
            className="p-2 px-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 transition-all flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
            title="Apagar eventos atuais e zerar contadores"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{resetting ? 'Zerando...' : 'Zerar'}</span>
          </button>

          <button
            onClick={fetchAnalytics}
            disabled={loading}
            className="p-2.5 rounded-xl bg-[#0B0B0E] border border-white/10 text-zinc-300 hover:text-white transition-all cursor-pointer"
            title="Atualizar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* ── FILTRO DE DISPOSITIVO ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-[#0B0B0E] border border-white/10 p-1 rounded-xl">
          {(
            [
              { id: 'all', label: `Todos (${events.length > 0 ? sessionStats.length : 0})` },
              { id: 'mobile', label: 'Celular' },
              { id: 'desktop', label: 'Computador' },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              onClick={() => setDeviceFilter(d.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                deviceFilter === d.id
                  ? 'bg-emerald-500 text-black font-bold'
                  : 'text-zinc-400 hover:text-white hover:bg-[#13131A]'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <Link
          to="/platform/intelligence"
          className="text-xs font-semibold text-zinc-400 hover:text-emerald-400 inline-flex items-center gap-1.5 transition-colors"
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Ir para desempenho das lojas (Multi-Tenant)</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* ── 1. 4 KPIs PRINCIPAIS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Sessões &amp; Visitas</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center">
              <Eye className="w-4 h-4 text-emerald-400" />
            </div>
          </div>
          <p className="text-3xl font-black text-white mt-3 font-mono">{totalSessions}</p>
          <p className="text-xs text-zinc-400 mt-1">
            <strong className="text-zinc-200">{uniqueVisitors}</strong> visitantes únicos · {totalPageViews} views
          </p>
        </div>

        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Abriram o Formulário</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center">
              <MousePointerClick className="w-4 h-4 text-amber-400" />
            </div>
          </div>
          <p className="text-3xl font-black text-white mt-3 font-mono">{formOpenSessions}</p>
          <p className="text-xs text-zinc-400 mt-1">
            <strong className="text-amber-400">{formOpenRate}%</strong> clicaram em &ldquo;Quero minha prévia&rdquo;
          </p>
        </div>

        <div className="bg-[#0B0B0E] border border-[#FF1E8A]/30 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-pink-300">Prévias Solicitadas (Leads)</span>
            <div className="w-8 h-8 rounded-xl bg-[#FF1E8A]/15 border border-[#FF1E8A]/30 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#FF1E8A]" />
            </div>
          </div>
          <p className="text-3xl font-black text-white mt-3 font-mono">{submittedLeadSessions}</p>
          <p className="text-xs text-zinc-400 mt-1">
            Conversão final: <strong className="text-emerald-400">{leadConversionRate}%</strong> das visitas
          </p>
        </div>

        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Tempo Ativo &amp; Rolagem</span>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center">
              <Clock className="w-4 h-4 text-cyan-400" />
            </div>
          </div>
          <p className="text-3xl font-black text-white mt-3 font-mono">{formatSeconds(avgActiveSeconds)}</p>
          <p className="text-xs text-zinc-400 mt-1">
            <strong className="text-emerald-400">{stayed5sPct}%</strong> ficaram +5s · Rolagem média <strong className="text-zinc-200">{avgScrollDepth}%</strong>
          </p>
        </div>
      </div>

      {/* ── 2. DIAGNÓSTICO AUTOMÁTICO + ORIGENS DE TRÁFEGO (INSTAGRAM / WHATSAPP / ADS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
            <Flame className="w-4 h-4" />
            <span>Diagnóstico em Tempo Real</span>
          </div>

          <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
            {smartInsights.map((ins, i) => (
              <div key={i} className="flex items-start gap-2.5 p-3 rounded-xl bg-[#13131A] border border-white/5">
                <span
                  className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                    ins.tone === 'red' ? 'bg-rose-500' : ins.tone === 'amber' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
                <p>{ins.text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-400" />
                <span>De Onde Vêm os Visitantes (Canais &amp; Redes)</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Detecta Instagram (Bio, Stories, Ads e navegador interno do Instagram), WhatsApp, Meta, TikTok e Google.
              </p>
            </div>
          </div>

          {originBreakdown.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              Aguardando primeiras visitas na nova Landing Page...
            </div>
          ) : (
            <div className="space-y-3">
              {originBreakdown.map((item) => (
                <div key={item.origin} className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-white">{item.origin}</span>
                    <span className="font-mono text-zinc-300">
                      {item.count} {item.count === 1 ? 'visita' : 'visitas'} ({item.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-[#13131A] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        item.origin === 'Instagram'
                          ? 'bg-[#FF1E8A]'
                          : item.origin === 'WhatsApp'
                          ? 'bg-emerald-500'
                          : 'bg-cyan-400'
                      }`}
                      style={{ width: `${Math.max(4, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {utmCampaignBreakdown.length > 0 && (
            <div className="pt-3 border-t border-white/10">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                Campanhas UTM Ativas
              </p>
              <div className="flex flex-wrap gap-1.5">
                {utmCampaignBreakdown.map((c) => (
                  <span
                    key={c.campaign}
                    className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-[#13131A] border border-white/10 text-zinc-200"
                  >
                    {c.campaign}: <strong className="text-emerald-400">{c.count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── 3. FUNIL DE CONVERSÃO DA NOVA LANDING PAGE + FORMULÁRIO DE 3 ETAPAS ── */}
      <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400" />
            <span>Funil Completo — Onde Avançam e Onde Desistem</span>
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Desde a abertura da página até cada um dos 3 passos do pedido de prévia grátis.
          </p>
        </div>

        <div className="space-y-4">
          {funnelSteps.map((step) => (
            <div key={step.label}>
              <div className="flex flex-wrap justify-between items-center gap-2 text-xs font-bold mb-1.5">
                <span className="text-white flex items-center gap-2">
                  <span>{step.label}</span>
                  {step.isBiggestDrop && (
                    <span className="px-2 py-0.5 rounded text-[10px] uppercase font-black bg-rose-500 text-white">
                      MAIOR PERDA (-{step.lostHere})
                    </span>
                  )}
                </span>
                <span className="font-mono text-white">
                  {step.count} ({step.pct}%)
                  {step.lostHere > 0 && (
                    <span className="text-rose-400 ml-2 font-normal">-{step.lostHere} saíram aqui</span>
                  )}
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-[#13131A] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    step.isBiggestDrop ? 'bg-rose-500' : step.pct >= 50 ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${step.count > 0 ? Math.max(3, step.pct) : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── 4. DESEMPENHO POR SEÇÃO DA LANDING (ONDE FICAM MAIS TEMPO & ONDE SAEM) ── */}
      <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400" />
            <span>Mapa por Seção da Nova Landing — Tempo de Atenção, Cliques e Desistências</span>
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Mostra quantas pessoas chegaram em cada seção, quantos segundos ficaram lendo/olhando os mockups e em qual seção fecharam a página.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-[#13131A] text-zinc-400 uppercase tracking-wider font-mono text-[11px]">
                <th className="py-3 px-4">Seção da Landing</th>
                <th className="py-3 px-4 text-center">Chegaram Aqui</th>
                <th className="py-3 px-4 text-center">Tempo Médio</th>
                <th className="py-3 px-4 text-center">Cliques na Seção</th>
                <th className="py-3 px-4 text-center">Desistiram Aqui</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {sectionPerformance.map((sec) => (
                <tr key={sec.key} className="hover:bg-[#13131A]/60 transition-colors">
                  <td className="py-3.5 px-4 font-semibold text-white">{sec.label}</td>
                  <td className="py-3.5 px-4 text-center font-mono text-zinc-200">
                    {sec.reachedCount} <span className="text-zinc-500">({sec.reachPct}%)</span>
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono font-bold text-emerald-400">
                    {sec.avgSec > 0 ? `${sec.avgSec}s` : '—'}
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono font-bold text-white">
                    {sec.sectionClicks}
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono">
                    {sec.exitsHere > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 font-bold">
                        {sec.exitsHere} ({sec.exitPct}%)
                      </span>
                    ) : (
                      <span className="text-zinc-500">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 5. ONDE MAIS CLICAM vs QUANTO TEMPO FICAM NA PÁGINA ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Cliques Reais */}
        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <MousePointerClick className="w-4 h-4 text-emerald-400" />
              <span>Onde Estão Mais Clicando (Botões &amp; Dúvidas FAQ)</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Descubra qual botão puxa mais pedidos de prévia e quais perguntas do FAQ mais abrem.
            </p>
          </div>

          {topClickedElements.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Nenhum clique registrado ainda neste período.
            </div>
          ) : (
            <div className="space-y-2.5">
              {topClickedElements.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#13131A] border border-white/10"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                        idx === 0 ? 'bg-[#FF1E8A] text-white' : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-zinc-100 truncate">{item.label}</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-400 text-xs shrink-0 ml-3">
                    {item.count} {item.count === 1 ? 'clique' : 'cliques'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Histograma Real de Tempo Ativo */}
        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>Distribuição de Tempo Ativo na Página</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Conta apenas enquanto a visitante está com a tela aberta e visível.
            </p>
          </div>

          <div className="h-44 flex items-end justify-between gap-3 pt-4 pb-2 border-b border-white/10">
            {dwellDistribution.map((dw) => (
              <div key={dw.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[11px] font-mono font-bold text-zinc-200">{dw.pct}%</span>
                <div
                  className={`w-full rounded-t-lg transition-all ${dw.color}`}
                  style={{ height: `${dw.count > 0 ? Math.max(10, dw.pct) : 3}%`, opacity: dw.count > 0 ? 1 : 0.25 }}
                  title={`${dw.label}: ${dw.count} sessões`}
                />
                <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap">{dw.label}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>
              Saída rápida (&lt; 5s):{' '}
              <strong className="text-rose-400 font-mono">
                {totalSessions > 0 ? 100 - stayed5sPct : 0}%
              </strong>
            </span>
            <span>
              Média geral: <strong className="text-white font-mono">{formatSeconds(avgActiveSeconds)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* ── 6. VOLUME DE VISITAS POR HORÁRIO / DIA + DISPOSITIVOS & NAVEGADORES ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span>Volume de Visitas &amp; Leads</span>
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Veja em quais horários ou dias seus anúncios trazem mais visitas.
              </p>
            </div>
            <div className="flex bg-[#13131A] p-1 rounded-xl">
              {(['hora', 'dia'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveVisitTab(tab)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeVisitTab === tab ? 'bg-emerald-500 text-black font-bold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab === 'hora' ? 'Por Horário' : 'Últimos 7 Dias'}
                </button>
              ))}
            </div>
          </div>

          <div className="h-44 flex items-end justify-between gap-3 pt-6 pb-2 border-b border-white/10">
            {visitChartBars.map((col) => (
              <div key={col.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-[10px] font-mono text-zinc-300">{col.visits}</span>
                <div className="w-full flex items-end justify-center gap-1 h-full">
                  <div
                    className="w-3.5 sm:w-5 rounded-t-md bg-emerald-500 transition-all"
                    style={{
                      height: col.visits > 0 ? `${Math.max(10, Math.round((col.visits / maxChartVal) * 100))}%` : '3px',
                      opacity: col.visits > 0 ? 1 : 0.25,
                    }}
                    title={`Visitas: ${col.visits}`}
                  />
                  {col.leads > 0 && (
                    <div
                      className="w-2.5 sm:w-3.5 rounded-t-md bg-[#FF1E8A]"
                      style={{ height: `${Math.max(14, Math.round((col.leads / maxChartVal) * 100))}%` }}
                      title={`Leads: ${col.leads}`}
                    />
                  )}
                </div>
                <span className="text-[10px] font-mono text-zinc-400">{col.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#0B0B0E] border border-white/10 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-extrabold text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-400" />
            <span>Dispositivos &amp; Navegadores</span>
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-[#13131A] border border-white/10 text-center">
              <Smartphone className="w-5 h-5 text-emerald-400 mx-auto mb-1" />
              <p className="text-2xl font-black text-white font-mono">{deviceCounts.mobile}</p>
              <p className="text-[11px] text-zinc-400">Celular</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#13131A] border border-white/10 text-center">
              <Monitor className="w-5 h-5 text-indigo-400 mx-auto mb-1" />
              <p className="text-2xl font-black text-white font-mono">{deviceCounts.desktop}</p>
              <p className="text-[11px] text-zinc-400">Computador</p>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Navegador / WebView
            </p>
            {browserBreakdown.length === 0 ? (
              <p className="text-xs text-zinc-500">Sem registros ainda.</p>
            ) : (
              browserBreakdown.map((b) => (
                <div key={b.browser} className="flex items-center justify-between text-xs py-1 border-b border-white/5 last:border-0">
                  <span className="text-zinc-200 font-medium">{b.browser}</span>
                  <span className="font-mono text-zinc-400">
                    {b.count} ({b.pct}%)
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── 7. FEED AO VIVO DE EVENTOS DA LANDING PAGE ── */}
      <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-extrabold text-base sm:text-lg text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-400" />
              <span>Feed Ao Vivo de Ações na Landing Page</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Cada entrada, seção lida, clique em botão e passo do formulário em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                placeholder="Buscar origem, botão, evento..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-[#13131A] border border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 w-full sm:w-[210px]"
              />
            </div>

            <div className="flex bg-[#13131A] rounded-xl p-1 gap-1">
              {(
                [
                  { key: 'all', label: 'Todos' },
                  { key: 'page_view', label: 'Visitas/Seções' },
                  { key: 'conversion', label: 'Cliques/Leads' },
                  { key: 'attention', label: 'Tempo/Saída' },
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  onClick={() => setSelectedCategory(c.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    selectedCategory === c.key
                      ? 'bg-emerald-500 text-black font-bold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-[#13131A] text-zinc-400 font-mono uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Horário</th>
                <th className="py-3 px-4">Origem</th>
                <th className="py-3 px-4">Ação / Evento</th>
                <th className="py-3 px-4">Seção / Botão</th>
                <th className="py-3 px-4">Aparelho</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading && events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-zinc-500">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto text-emerald-400 mb-2" />
                    Carregando telemetria...
                  </td>
                </tr>
              ) : filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-zinc-500">
                    Nenhum evento registrado ainda. Abra a Landing Page em outra aba para ver os eventos chegarem ao vivo!
                  </td>
                </tr>
              ) : (
                filteredEvents
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((evt) => {
                    const date = new Date(evt.created_at);
                    const origin = resolveTrafficOrigin(evt);
                    const sectionOrBtn =
                      (evt.element_id && ELEMENT_FRIENDLY_LABELS[evt.element_id]) ||
                      (evt.step_name && SECTION_LABEL_MAP[evt.step_name]) ||
                      evt.metadata?.label ||
                      evt.element_id ||
                      evt.step_name ||
                      '—';

                    return (
                      <tr key={evt.id} className="hover:bg-[#13131A]/70 transition-colors">
                        <td className="py-3 px-4 font-mono text-zinc-300 whitespace-nowrap">
                          {date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          <span className="text-[10px] text-zinc-500 block">
                            {date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                              origin === 'Instagram'
                                ? 'bg-[#FF1E8A]/15 text-[#FF6EB4] border-[#FF1E8A]/35'
                                : origin === 'WhatsApp'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                : 'bg-white/5 text-zinc-300 border-white/10'
                            }`}
                          >
                            {origin}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-white">
                          {evt.event_name}
                          {evt.duration_ms ? (
                            <span className="ml-2 text-[11px] font-mono text-emerald-400">
                              ({Math.round(evt.duration_ms / 1000)}s)
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-zinc-300 max-w-[280px] truncate">{sectionOrBtn}</td>
                        <td className="py-3 px-4 whitespace-nowrap text-zinc-400">
                          <div className="flex items-center gap-1.5">
                            {getDeviceIcon(evt.device_type)}
                            <span>{evt.os || evt.device_type || 'desktop'}</span>
                            {evt.browser ? <span className="text-zinc-500">· {evt.browser}</span> : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 bg-[#13131A] border-t border-white/10 flex items-center justify-between text-xs text-zinc-400">
          <span>{filteredEvents.length} eventos registrados</span>
          <div className="flex items-center gap-2">
            <button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg bg-[#0B0B0E] border border-white/10 text-zinc-300 disabled:opacity-30 cursor-pointer"
            >
              Anterior
            </button>
            <span className="font-mono text-zinc-300">
              {currentPage} / {Math.max(1, Math.ceil(filteredEvents.length / itemsPerPage))}
            </span>
            <button
              disabled={currentPage >= Math.ceil(filteredEvents.length / itemsPerPage)}
              onClick={() => setCurrentPage((p) => p + 1)}
              className="px-2.5 py-1 rounded-lg bg-[#0B0B0E] border border-white/10 text-zinc-300 disabled:opacity-30 cursor-pointer"
            >
              Próximo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
