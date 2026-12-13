import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  Loader2,
  MessageCircle,
  Scissors,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';
import { formatBrPhoneMask, validateBrPhone } from '../../lib/phoneValidation';
import { useLockBodyScroll } from '../../hooks/useLockBodyScroll';
import {
  buildPreviewWhatsAppUrl,
  getStoredUTMs,
  trackPreviewFormStep,
  trackPreviewLeadSubmitted,
  trackPreviewWhatsAppClick,
} from '../../lib/marketingEvents';

interface PreviewLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SEGMENTS = [
  {
    id: 'Manicure / Nail designer',
    label: 'Manicure / Nail designer',
    hint: 'Unhas, alongamento, esmalteria',
    icon: Sparkles,
  },
  {
    id: 'Salão de beleza',
    label: 'Salão de beleza',
    hint: 'Cabelo, escova, coloração e equipe',
    icon: Store,
  },
  {
    id: 'Lash designer',
    label: 'Lash designer',
    hint: 'Extensão de cílios e estética do olhar',
    icon: Eye,
  },
  {
    id: 'Sobrancelhas',
    label: 'Sobrancelhas',
    hint: 'Design, brow lamination, micropigmentação',
    icon: Scissors,
  },
  {
    id: 'Outro',
    label: 'Outro',
    hint: 'Estética, depilação, maquiagem ou barbearia',
    icon: CheckCircle2,
  },
] as const;

export function PreviewLeadModal({ isOpen, onClose }: PreviewLeadModalProps) {
  useLockBodyScroll(isOpen);

  const [step, setStep] = useState<1 | 2 | 3 | 'success'>(1);
  const [segment, setSegment] = useState<string>('');
  const [businessName, setBusinessName] = useState<string>('');
  const [whatsapp, setWhatsapp] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const businessInputRef = useRef<HTMLInputElement>(null);
  const whatsappInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    if (step === 2) {
      const timer = setTimeout(() => businessInputRef.current?.focus(), 140);
      return () => clearTimeout(timer);
    }
    if (step === 3) {
      const timer = setTimeout(() => whatsappInputRef.current?.focus(), 140);
      return () => clearTimeout(timer);
    }
  }, [isOpen, step]);

  const handleClose = () => {
    if (submitting) return;
    onClose();
    if (step === 'success') {
      setTimeout(() => {
        setStep(1);
        setSegment('');
        setBusinessName('');
        setWhatsapp('');
        setEmail('');
        setError(null);
      }, 260);
    }
  };

  const handleSelectSegment = (selected: string) => {
    setSegment(selected);
    setError(null);
    trackPreviewFormStep(2, 'step_2_business_name', selected);
    setStep(2);
  };

  const handleContinueToStep3 = () => {
    const trimmed = businessName.trim();
    if (trimmed.length < 2) {
      setError('Digite o nome do seu salão ou studio para montarmos a sua prévia.');
      businessInputRef.current?.focus();
      return;
    }
    setError(null);
    trackPreviewFormStep(3, 'step_3_whatsapp', segment);
    setStep(3);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = businessName.trim();
    if (trimmedName.length < 2) {
      setStep(2);
      setError('Digite o nome do seu salão ou studio.');
      return;
    }

    const phoneCheck = validateBrPhone(whatsapp);
    if (!phoneCheck.valid) {
      setError('Confira o WhatsApp: precisa ter DDD + número');
      whatsappInputRef.current?.focus();
      return;
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Confira o e-mail digitado ou deixe em branco (ele é opcional).');
      return;
    }

    setSubmitting(true);
    try {
      const utms = getStoredUTMs();

      const { error: rpcError } = await (supabase as any).rpc('submit_landing_preview_lead', {
        p_segment: segment || 'Outro',
        p_business_name: trimmedName,
        p_whatsapp: phoneCheck.digits,
        p_email: trimmedEmail || null,
        p_utm_source: utms.utm_source || null,
        p_utm_medium: utms.utm_medium || null,
        p_utm_campaign: utms.utm_campaign || null,
        p_utm_content: utms.utm_content || null,
        p_utm_term: utms.utm_term || null,
        p_referrer: utms.referrer || null,
        p_page_url: utms.landing_url || (typeof window !== 'undefined' ? window.location.href : null),
      });

      if (rpcError) {
        console.warn('[PreviewLeadModal] Aviso ao gravar lead via RPC:', rpcError.message);
      }

      trackPreviewLeadSubmitted(segment || 'Outro');
      setStep('success');
    } catch (err) {
      console.warn('[PreviewLeadModal] Falha de rede ao enviar lead, liberando contingência WhatsApp:', err);
      trackPreviewLeadSubmitted(segment || 'Outro');
      setStep('success');
    } finally {
      setSubmitting(false);
    }
  };

  if (typeof document === 'undefined') return null;

  const progressPct = step === 1 ? 33 : step === 2 ? 66 : 100;
  const whatsappUrl = buildPreviewWhatsAppUrl(businessName, segment);

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={handleClose}
          className="fixed inset-0 z-[1000000] flex items-end sm:items-center justify-center sm:p-4"
          style={{
            background: 'rgba(8, 8, 14, 0.50)',
            backdropFilter: 'blur(12px) saturate(140%)',
            WebkitBackdropFilter: 'blur(12px) saturate(140%)',
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="rf-preview-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[28px] border overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
            style={{
              background: 'linear-gradient(155deg, rgba(32, 30, 44, 0.64) 0%, rgba(18, 18, 26, 0.56) 100%)',
              backdropFilter: 'blur(36px) saturate(200%)',
              WebkitBackdropFilter: 'blur(36px) saturate(200%)',
              borderColor: 'rgba(255, 255, 255, 0.22)',
              boxShadow: '0 28px 80px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.24), inset 0 0 0 1px rgba(255, 255, 255, 0.06)',
              color: '#FFFFFF',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
          >
            {/* Ambient light orbs for real frosted-glass depth */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-16 w-56 h-56 rounded-full z-0"
              style={{
                background: 'radial-gradient(circle, rgba(255, 30, 138, 0.18) 0%, transparent 70%)',
                filter: 'blur(24px)',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -left-16 w-60 h-60 rounded-full z-0"
              style={{
                background: 'radial-gradient(circle, rgba(147, 197, 253, 0.10) 0%, transparent 70%)',
                filter: 'blur(28px)',
              }}
            />

            {/* Mobile grab bar */}
            <div className="relative z-10 flex justify-center pt-3 pb-1 sm:hidden shrink-0">
              <div className="w-11 h-1.5 rounded-full bg-white/25" />
            </div>

            {/* Header */}
            <div className="relative z-10 px-6 pt-4 pb-4 border-b border-white/15 shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  {(step === 2 || step === 3) && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep(step === 3 ? 2 : 1);
                      }}
                      aria-label="Voltar etapa anterior"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white transition-colors hover:bg-white/20 shrink-0 cursor-pointer"
                      style={{
                        background: 'rgba(255, 255, 255, 0.10)',
                        border: '1px solid rgba(255, 255, 255, 0.18)',
                        backdropFilter: 'blur(12px)',
                        WebkitBackdropFilter: 'blur(12px)',
                      }}
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  )}
                  <div className="min-w-0">
                    <span
                      className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em]"
                      style={{ color: '#FF1E8A' }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FF1E8A]" />
                      {step === 'success' ? 'Prévia solicitada' : `Passo ${step} de 3 · Prévia grátis`}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Fechar janela"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/20 transition-colors shrink-0 cursor-pointer"
                  style={{
                    background: 'rgba(255, 255, 255, 0.10)',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {step !== 'success' && (
                <div className="mt-3.5 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      background: '#FF1E8A',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Content */}
            <div className="relative z-10 px-6 py-6 overflow-y-auto overscroll-contain">
              {/* ETAPA 1 — Um toque, sem digitar */}
              {step === 1 && (
                <div>
                  <h2
                    id="rf-preview-modal-title"
                    className="text-2xl font-bold tracking-tight text-white leading-tight"
                  >
                    Você é o quê?
                  </h2>
                  <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
                    Toque na opção do seu negócio para montarmos a prévia com a sua cara.
                  </p>

                  <div className="mt-5 space-y-2.5">
                    {SEGMENTS.map((item) => {
                      const Icon = item.icon;
                      const isSelected = segment === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectSegment(item.id)}
                          className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl border text-left transition-all active:scale-[0.99] cursor-pointer"
                          style={{
                            background: isSelected
                              ? 'rgba(255, 30, 138, 0.20)'
                              : 'rgba(255, 255, 255, 0.07)',
                            borderColor: isSelected
                              ? 'rgba(255, 30, 138, 0.65)'
                              : 'rgba(255, 255, 255, 0.16)',
                            backdropFilter: 'blur(16px) saturate(160%)',
                            WebkitBackdropFilter: 'blur(16px) saturate(160%)',
                            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.14)',
                          }}
                        >
                          <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            style={{
                              background: 'rgba(255, 30, 138, 0.18)',
                              border: '1px solid rgba(255, 30, 138, 0.28)',
                              color: '#FF1E8A',
                            }}
                          >
                            <Icon className="w-5 h-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-[15px] font-bold text-white leading-tight">
                              {item.label}
                            </p>
                            <p className="text-xs text-zinc-400 mt-0.5 truncate">
                              {item.hint}
                            </p>
                          </div>
                          <ArrowRight className="w-4 h-4 text-white/40 shrink-0" />
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-center text-zinc-400 mt-5">
                    7 dias grátis · Planos a partir de R$ 17,90/mês · Sem cartão para testar
                  </p>
                </div>
              )}

              {/* ETAPA 2 — Nome do salão/studio */}
              {step === 2 && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleContinueToStep3();
                  }}
                >
                  <div
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold text-zinc-200 mb-3"
                    style={{
                      background: 'rgba(255, 255, 255, 0.10)',
                      border: '1px solid rgba(255, 255, 255, 0.18)',
                      backdropFilter: 'blur(12px)',
                      WebkitBackdropFilter: 'blur(12px)',
                    }}
                  >
                    <Check className="w-3.5 h-3.5 text-[#FF1E8A]" />
                    <span>{segment}</span>
                  </div>

                  <h2
                    id="rf-preview-modal-title"
                    className="text-2xl font-bold tracking-tight text-white leading-tight"
                  >
                    Qual é o nome do seu salão/studio?
                  </h2>
                  <p className="text-sm text-zinc-300/80 mt-1.5 leading-relaxed">
                    Vamos usar esse nome para montar a prévia da sua página de agendamento.
                  </p>

                  <div className="mt-5">
                    <label
                      htmlFor="rf-lead-business-name"
                      className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-2"
                    >
                      Nome do seu salão ou studio
                    </label>
                    <input
                      id="rf-lead-business-name"
                      ref={businessInputRef}
                      type="text"
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Ex: Studio Bela Unha ou Espaço Ana Silva"
                      autoComplete="organization"
                      enterKeyHint="next"
                      maxLength={120}
                      className="w-full h-14 px-4 rounded-2xl text-base text-white placeholder:text-white/40 focus:outline-none transition-colors"
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        backdropFilter: 'blur(16px) saturate(160%)',
                        WebkitBackdropFilter: 'blur(16px) saturate(160%)',
                        border: error
                          ? '1.5px solid #EF4444'
                          : '1px solid rgba(255, 255, 255, 0.20)',
                        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.10)',
                      }}
                    />
                    {error && (
                      <p className="text-xs font-semibold text-red-400 mt-2" role="alert">
                        {error}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="mt-5 w-full h-14 rounded-full font-extrabold text-[15px] text-white flex items-center justify-center gap-2 transition-transform active:scale-[0.98] cursor-pointer"
                    style={{ background: '#FF1E8A' }}
                  >
                    <span>Continuar</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}

              {/* ETAPA 3 — WhatsApp + E-mail opcional */}
              {step === 3 && (
                <form onSubmit={handleSubmit} noValidate>
                  <div
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold text-zinc-200 mb-3 max-w-full"
                    style={{
                      background: 'rgba(255, 255, 255, 0.10)',
                      border: '1px solid rgba(255, 255, 255, 0.18)',
                      backdropFilter: 'blur(12px)',
                      WebkitBackdropFilter: 'blur(12px)',
                    }}
                  >
                    <Check className="w-3.5 h-3.5 text-[#FF1E8A] shrink-0" />
                    <span className="truncate">
                      {businessName.trim()} · {segment}
                    </span>
                  </div>

                  <h2
                    id="rf-preview-modal-title"
                    className="text-2xl font-bold tracking-tight text-white leading-tight"
                  >
                    Para onde mandamos sua prévia?
                  </h2>
                  <p className="text-sm text-zinc-300/80 mt-1.5 leading-relaxed">
                    Informe seu WhatsApp com DDD para enviarmos o link da sua prévia personalizada.
                  </p>

                  <div className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="rf-lead-whatsapp"
                        className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-2"
                      >
                        WhatsApp com DDD *
                      </label>
                      <input
                        id="rf-lead-whatsapp"
                        ref={whatsappInputRef}
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        value={whatsapp}
                        onChange={(e) => {
                          setWhatsapp(formatBrPhoneMask(e.target.value));
                          if (error) setError(null);
                        }}
                        placeholder="(27) 99999-9999"
                        maxLength={16}
                        className="w-full h-14 px-4 rounded-2xl text-base text-white placeholder:text-white/40 focus:outline-none transition-colors"
                        style={{
                          background: 'rgba(255, 255, 255, 0.08)',
                          backdropFilter: 'blur(16px) saturate(160%)',
                          WebkitBackdropFilter: 'blur(16px) saturate(160%)',
                          border: error
                            ? '1.5px solid #EF4444'
                            : '1px solid rgba(255, 255, 255, 0.20)',
                          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.10)',
                        }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rf-lead-email"
                        className="block text-xs font-semibold text-zinc-300/80 mb-2"
                      >
                        E-mail (opcional, só se quiser receber por lá também)
                      </label>
                      <input
                        id="rf-lead-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="seuemail@exemplo.com"
                        maxLength={160}
                        className="w-full h-12 px-4 rounded-2xl text-sm text-white placeholder:text-white/40 focus:outline-none transition-colors"
                        style={{
                          background: 'rgba(255, 255, 255, 0.08)',
                          backdropFilter: 'blur(16px) saturate(160%)',
                          WebkitBackdropFilter: 'blur(16px) saturate(160%)',
                          border: '1px solid rgba(255, 255, 255, 0.16)',
                          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                        }}
                      />
                    </div>
                  </div>

                  {error && (
                    <p
                      className="text-xs font-semibold text-red-400 mt-3 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/25"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-5 w-full h-14 rounded-full font-extrabold text-[15px] text-white flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                    style={{ background: '#FF1E8A' }}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Enviando pedido...</span>
                      </>
                    ) : (
                      <>
                        <span>Montar minha prévia grátis</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <p className="text-xs text-center text-zinc-300 mt-3 leading-relaxed">
                    Sem compromisso. A gente monta com as suas cores e te manda no WhatsApp. Sem spam.
                  </p>

                  <p className="text-[11px] text-center text-zinc-500 mt-2 leading-relaxed">
                    Ao enviar, você concorda em receber sua prévia da RAFFROS pelo WhatsApp (e e-mail, se informado), conforme a LGPD.
                  </p>
                </form>
              )}

              {/* TELA DE SUCESSO */}
              {step === 'success' && (
                <div className="text-center py-2">
                  <div
                    className="w-16 h-16 rounded-full mx-auto flex items-center justify-center mb-4"
                    style={{
                      background: 'rgba(16, 185, 129, 0.16)',
                      border: '1px solid rgba(16, 185, 129, 0.38)',
                      backdropFilter: 'blur(12px)',
                      WebkitBackdropFilter: 'blur(12px)',
                    }}
                  >
                    <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                  </div>

                  <h2
                    id="rf-preview-modal-title"
                    className="text-2xl font-bold tracking-tight text-white leading-snug"
                  >
                    Pronto! Vamos montar a prévia do{' '}
                    <span style={{ color: '#FF1E8A' }}>{businessName.trim()}</span> e te chamar no WhatsApp
                  </h2>

                  <div
                    className="mt-4 px-4 py-3.5 text-sm text-zinc-200 leading-relaxed"
                    style={{
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      backdropFilter: 'blur(16px)',
                      WebkitBackdropFilter: 'blur(16px)',
                      borderRadius: '18px',
                    }}
                  >
                    Já recebemos seus dados para montar sua página com a sua logo e suas cores, com <strong>7 dias grátis</strong> para você testar. Se quiser adiantar o atendimento agora mesmo, é só tocar no botão abaixo:
                  </div>

                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackPreviewWhatsAppClick('modal_success_button', segment)}
                    className="mt-6 w-full h-14 rounded-full font-extrabold text-[15px] text-white flex items-center justify-center gap-2.5 transition-transform active:scale-[0.98]"
                    style={{ background: '#25D366', color: '#052E16' }}
                  >
                    <MessageCircle className="w-5 h-5" />
                    <span>Chamar no WhatsApp agora</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleClose}
                    className="mt-3 w-full h-11 rounded-full text-xs font-semibold text-zinc-200 hover:text-white bg-white/8 border border-white/15 hover:bg-white/14 transition-colors cursor-pointer"
                  >
                    Voltar para a página
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
