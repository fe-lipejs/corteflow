import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getTenantPublicUrl } from '../../lib/tenantUrl';
import { motion } from 'framer-motion';
import {
  Building2, CheckCircle, Ban, Clock, XCircle,
  Users, UserCheck, Briefcase, Calendar,
  DollarSign, TrendingUp, BarChart3, CreditCard,
  ArrowUpRight, Activity, Sparkles, Phone, Target
} from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';
import AdminPageHeader from './components/AdminPageHeader';
import { AdminCardsSkeleton } from './components/AdminSkeleton';
import AdminEmptyState from './components/AdminEmptyState';
import AdminBadge from './components/AdminBadge';

// ── Types ────────────────────────────────────────────────────────────────────
interface DashboardStats {
  tenants: {
    total: number;
    active: number;
    blocked: number;
    trial: number;
    canceled: number;
  };
  users: {
    total: number;
    clients: number;
    professionals: number;
  };
  bookings: {
    total: number;
  };
  revenue: {
    monthly: number;
    annual: number;
    total: number;
    avgTicket: number;
  };
  recentTenants: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    business_type: string;
    created_at: string;
  }>;
  recentLandingLeads: Array<{
    id: string;
    business_name: string;
    business_type: string;
    segment_raw: string | null;
    whatsapp: string | null;
    email: string | null;
    channel: string;
    utm_source: string | null;
    utm_campaign: string | null;
    stage: string;
    created_at: string;
  }>;
  totalLandingLeads: number;
}

// ── Queries ──────────────────────────────────────────────────────────────────
async function fetchDashboardStats(): Promise<DashboardStats> {
  const [
    { data: tenants },
    { data: profiles },
    { count: totalBookings },
    { data: recentTenants },
    { data: subs },
    { data: customPricing },
    { data: recentLandingLeads, count: totalLandingLeads }
  ] = await Promise.all([
    supabase.from('tenants').select('status'),
    supabase.from('profiles').select('role'),
    supabase.from('bookings').select('*', { count: 'exact', head: true }),
    supabase.from('tenants').select('id,name,slug,status,business_type,created_at').order('created_at', { ascending: false }).limit(6),
    supabase.from('subscriptions').select('tenant_id, plan_id, status, plans(plan_prices(amount, currency))').eq('status', 'active'),
    supabase.from('custom_pricing').select('tenant_id, plan_id, amount_override'),
    supabase
      .from('cliente_captacao')
      .select('id,business_name,business_type,segment_raw,whatsapp,email,channel,utm_source,utm_campaign,stage,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(8)
  ]);

  const tenantList = tenants ?? [];
  const profileList = profiles ?? [];
  const subsList = (subs ?? []) as any[];
  const customPricingList = customPricing ?? [];

  // Revenue calculation from active subscriptions (respecting custom overrides)
  let monthlyRevenue = 0;
  subsList.forEach((sub) => {
    const override = customPricingList.find(c => c.tenant_id === sub.tenant_id && c.plan_id === sub.plan_id);

    if (override && override.amount_override !== undefined) {
      monthlyRevenue += Number(override.amount_override);
    } else {
      const prices: any[] = sub.plans?.plan_prices ?? [];
      const brlPrice = prices.find((p: any) => p.currency === 'BRL') ?? prices[0];
      if (brlPrice) monthlyRevenue += Number(brlPrice.amount ?? 0);
    }
  });

  return {
    tenants: {
      total: tenantList.length,
      active: tenantList.filter(t => t.status === 'active').length,
      blocked: tenantList.filter(t => t.status === 'blocked').length,
      trial: tenantList.filter(t => t.status === 'trial').length,
      canceled: tenantList.filter(t => t.status === 'canceled').length,
    },
    users: {
      total: profileList.length,
      clients: profileList.filter(p => p.role === 'client').length,
      professionals: profileList.filter(p => p.role === 'professional').length,
    },
    bookings: {
      total: totalBookings ?? 0,
    },
    revenue: {
      monthly: monthlyRevenue,
      annual: monthlyRevenue * 12,
      total: monthlyRevenue * 12,
      avgTicket: subsList.length > 0 ? monthlyRevenue / subsList.length : 0,
    },
    recentTenants: recentTenants ?? [],
    recentLandingLeads: (recentLandingLeads as any[]) ?? [],
    totalLandingLeads: totalLandingLeads ?? 0,
  };
}

// ── Components ────────────────────────────────────────────────────────────────
interface StatCardProps {
  icon: React.ElementType;
  label: string;
  value: string | number;
  sub?: string;
  trend?: 'up' | 'down' | 'neutral';
  accent?: string;
  delay?: number;
}

function StatCard({ icon: Icon, label, value, sub, accent = '#10b981', delay = 0 }: StatCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="bg-[#0B0B0E] border border-white/10 rounded-2xl p-5 hover:border-emerald-500/30 hover:shadow-2xl hover:shadow-emerald-500/5 transition-all group shadow-lg"
    >
      <div className="flex items-start justify-between mb-4">
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">{label}</p>
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center transition-transform group-hover:scale-110"
          style={{ background: `${accent}20` }}
        >
          <Icon className="w-4 h-4" style={{ color: accent }} />
        </div>
      </div>
      <p className="text-2xl font-bold text-white mb-1 tracking-tight">{value}</p>
      {sub && <p className="text-xs text-zinc-500">{sub}</p>}
    </motion.div>
  );
}

function BusinessTypeLabel(type: string) {
  const map: Record<string, string> = {
    barbearia: 'Barbearia',
    salao: 'Salão',
    esmalteria: 'Esmalteria',
  };
  return map[type] ?? type;
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function AdminDashboard() {
  const { data: stats, isLoading, isError } = useQuery({
    queryKey: ['admin_dashboard_stats'],
    queryFn: fetchDashboardStats,
    staleTime: 1000 * 60 * 2, // 2 min cache
  });

  const fmt = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(val);

  if (isLoading) {
    return (
      <div className="space-y-8">
        <AdminPageHeader title="Dashboard" subtitle="Visão global da plataforma" icon={<BarChart3 className="w-5 h-5" />} />
        <AdminCardsSkeleton cols={5} />
        <AdminCardsSkeleton cols={4} />
        <AdminCardsSkeleton cols={3} />
      </div>
    );
  }

  if (isError || !stats) {
    return (
      <div className="space-y-8">
        <AdminPageHeader title="Dashboard" subtitle="Visão global da plataforma" icon={<BarChart3 className="w-5 h-5" />} />
        <AdminEmptyState
          title="Erro ao carregar dados"
          description="Não foi possível conectar ao banco de dados. Verifique a conexão com o Supabase."
          icon={<Ban className="w-7 h-7" />}
        />
      </div>
    );
  }

  const { tenants, users, bookings, revenue, recentTenants, recentLandingLeads, totalLandingLeads } = stats;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        title="Dashboard"
        subtitle="Visão global da plataforma"
        icon={<BarChart3 className="w-5 h-5" />}
      />

      {/* ── Live Analytics Shortcut Banner ── */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-gradient-to-r from-emerald-950/30 via-[#0B0B0E] to-[#0B0B0E] border border-emerald-500/30 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl relative overflow-hidden group"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 shadow-lg shadow-emerald-500/10">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold text-base text-white flex items-center gap-2">
              Motor de Visitas, Cliques &amp; Tráfego Ativo
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981] animate-pulse" />
            </h3>
            <p className="text-xs text-zinc-400">
              Acompanhe em tempo real os acessos à Landing Page, tráfego do Instagram e engajamento com a Playlist &amp; Mensagens de Fé.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/platform/analytics"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs transition-all shadow-lg shadow-emerald-500/20 cursor-pointer active:scale-95"
          >
            <Activity className="w-4 h-4" />
            <span>Analytics da Landing Page</span>
          </Link>
          <Link
            to="/platform/captacao"
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#FF1E8A]/15 hover:bg-[#FF1E8A]/25 border border-[#FF1E8A]/40 text-[#FF6EB4] font-bold text-xs transition-all cursor-pointer active:scale-95"
          >
            <Target className="w-4 h-4" />
            <span>Leads Cadastrados ({totalLandingLeads})</span>
          </Link>
          <Link
            to="/platform/intelligence"
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 font-semibold text-xs transition-all cursor-pointer active:scale-95"
          >
            <span>Desempenho Lojas</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </motion.div>

      {/* ── Leads Recentes da Nova Landing Page (Prévia Grátis) ── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs font-bold uppercase tracking-widest text-pink-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Leads Cadastrados — Prévia Grátis &amp; Captação ({totalLandingLeads})</span>
          </p>
          <Link
            to="/platform/captacao"
            className="text-xs font-bold text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            <span>Abrir CRM Completo</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="bg-[#0B0B0E] border border-[#FF1E8A]/25 rounded-2xl overflow-hidden shadow-xl">
          {recentLandingLeads.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-400">
              Nenhum lead cadastrado ainda. Assim que alguém preencher o formulário &ldquo;Quero minha prévia grátis&rdquo; na Landing Page, os dados (salão, segmento, WhatsApp, e-mail e origem Instagram/WhatsApp) aparecem aqui!
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {recentLandingLeads.map((lead) => {
                const cleanWa = (lead.whatsapp || '').replace(/\D/g, '');
                const waNumber = cleanWa.startsWith('55') ? cleanWa : `55${cleanWa}`;
                const waGreeting = encodeURIComponent(
                  `Oi! Tudo bem? Vi seu pedido de prévia grátis da RAFFROS para o *${lead.business_name}*. Vou montar sua página com as suas cores para você testar 7 dias grátis!`
                );
                return (
                  <div
                    key={lead.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-white/[0.03] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-white">{lead.business_name}</p>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF1E8A]/15 text-[#FF6EB4] border border-[#FF1E8A]/30">
                          {lead.segment_raw || BusinessTypeLabel(lead.business_type)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/5 text-zinc-300 border border-white/10">
                          {lead.channel}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1">
                        {lead.whatsapp ? `WhatsApp: +${waNumber}` : 'Sem WhatsApp'}
                        {lead.email ? ` · E-mail: ${lead.email}` : ''}
                        {lead.utm_campaign ? ` · Campanha: ${lead.utm_campaign}` : ''}
                        {' · '}
                        {new Date(lead.created_at).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {cleanWa && (
                        <a
                          href={`https://wa.me/${waNumber}?text=${waGreeting}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs transition-all"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Chamar no WhatsApp</span>
                        </a>
                      )}
                      <Link
                        to="/platform/captacao"
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200"
                      >
                        Gerenciar
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ── Empresas ── */}
      <section>
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-3">Empresas</p>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <StatCard icon={Building2} label="Total" value={tenants.total} accent="#10b981" delay={0} />
          <StatCard icon={CheckCircle} label="Ativas" value={tenants.active} accent="#10b981" delay={0.05} sub={`${tenants.total > 0 ? Math.round(tenants.active / tenants.total * 100) : 0}% do total`} />
          <StatCard icon={Clock} label="Em Trial" value={tenants.trial} accent="#f59e0b" delay={0.1} />
          <StatCard icon={Ban} label="Bloqueadas" value={tenants.blocked} accent="#ef4444" delay={0.15} />
          <StatCard icon={XCircle} label="Canceladas" value={tenants.canceled} accent="#71717a" delay={0.2} />
        </div>
      </section>

      {/* ── Usuários ── */}
      <section>
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-3">Usuários</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <StatCard icon={Users} label="Total de Usuários" value={users.total} accent="#10b981" delay={0.25} />
          <StatCard icon={UserCheck} label="Clientes" value={users.clients} accent="#34d399" delay={0.3} />
          <StatCard icon={Briefcase} label="Profissionais" value={users.professionals} accent="#10b981" delay={0.35} />
        </div>
      </section>

      {/* ── Agendamentos + Receita ── */}
      <section>
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-3">Agendamentos &amp; Receita</p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard icon={Calendar} label="Agendamentos" value={bookings.total} accent="#10b981" delay={0.4} />
          <StatCard icon={DollarSign} label="MRR" value={fmt(revenue.monthly)} accent="#10b981" delay={0.45} sub="Receita mensal recorrente" />
          <StatCard icon={TrendingUp} label="ARR" value={fmt(revenue.annual)} accent="#34d399" delay={0.5} sub="Receita anual projetada" />
          <StatCard icon={CreditCard} label="Ticket Médio" value={fmt(revenue.avgTicket)} accent="#f59e0b" delay={0.55} sub="Por assinatura ativa" />
        </div>
      </section>

      {/* ── Últimas Empresas ── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">Empresas Recentes</p>
        </div>
        <div className="bg-[#0B0B0E] border border-white/10 rounded-2xl overflow-hidden shadow-xl">
          {recentTenants.length === 0 ? (
            <AdminEmptyState
              title="Nenhuma empresa cadastrada"
              description="Quando uma barbearia ou salão se cadastrar, aparecerá aqui."
              icon={<Building2 className="w-6 h-6" />}
            />
          ) : (
            <div className="divide-y divide-white/5">
              {recentTenants.map((tenant, i) => (
                <motion.div
                  key={tenant.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.6 + i * 0.05 }}
                  className="flex items-center justify-between px-5 py-3.5 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-9 h-9 bg-emerald-500/15 border border-emerald-500/30 rounded-xl flex items-center justify-center text-emerald-400 font-bold text-xs shadow-xs">
                      {tenant.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-zinc-100">{tenant.name}</p>
                      <p className="text-xs text-zinc-400">{getTenantPublicUrl(tenant.slug).replace(/^https?:\/\//, '')} · {BusinessTypeLabel(tenant.business_type)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link
                      to={`/platform/tenants/${tenant.id}/analytics`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-500/30 text-xs font-semibold text-zinc-300 hover:text-emerald-400 transition-all"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Ver métricas</span>
                    </Link>
                    <AdminBadge value={tenant.status} dot />
                    <p className="text-xs text-zinc-500 hidden md:block">
                      {new Date(tenant.created_at).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
