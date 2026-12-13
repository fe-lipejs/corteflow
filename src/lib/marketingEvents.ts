import { trackEvent } from './analytics';

export const RAFFROS_ADS_WHATSAPP = '5527992024518';
export const RAFFROS_ADS_WHATSAPP_DISPLAY = '(27) 99202-4518';

export interface CapturedUTMs {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  fbclid?: string;
  gclid?: string;
  referrer?: string;
  landing_url?: string;
}

const UTM_STORAGE_KEY = 'rf_marketing_utms_v1';

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    gtag?: (...args: any[]) => void;
  }
}

/**
 * Captura e persiste os parâmetros UTM da URL na primeira entrada da sessão,
 * garantindo que a origem do anúncio não se perca ao rolar ou abrir o formulário.
 */
export function captureAndPersistUTMs(): CapturedUTMs {
  if (typeof window === 'undefined') return {};

  let stored: CapturedUTMs = {};
  try {
    const raw = sessionStorage.getItem(UTM_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = {};
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const fresh: CapturedUTMs = {
      utm_source: params.get('utm_source') || stored.utm_source || undefined,
      utm_medium: params.get('utm_medium') || stored.utm_medium || undefined,
      utm_campaign: params.get('utm_campaign') || stored.utm_campaign || undefined,
      utm_content: params.get('utm_content') || stored.utm_content || undefined,
      utm_term: params.get('utm_term') || stored.utm_term || undefined,
      fbclid: params.get('fbclid') || stored.fbclid || undefined,
      gclid: params.get('gclid') || stored.gclid || undefined,
      referrer: stored.referrer || document.referrer || undefined,
      landing_url: stored.landing_url || window.location.href,
    };

    sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return stored;
  }
}

export function getStoredUTMs(): CapturedUTMs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(UTM_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors in restricted webviews
  }
  return captureAndPersistUTMs();
}

function fireMetaPixel(eventName: string, params?: Record<string, any>) {
  try {
    // Para ativar o Meta Pixel, descomente o script do Pixel em index.html com seu PIXEL_ID.
    if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
      if (params) {
        window.fbq('track', eventName, params);
      } else {
        window.fbq('track', eventName);
      }
    }
  } catch {
    // non-blocking
  }
}

function fireGoogleAnalytics(eventName: string, params?: Record<string, any>) {
  try {
    // Para ativar o Google Analytics 4, descomente o script gtag em index.html com seu MEASUREMENT_ID.
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', eventName, params || {});
    }
  } catch {
    // non-blocking
  }
}

/**
 * Dispara PageView + ViewContent na abertura da Landing Page.
 */
export function trackLandingView() {
  const utms = captureAndPersistUTMs();

  trackEvent('landing_view_content', {
    eventType: 'page_view',
    source: 'marketing',
    metadata: {
      offer: 'previa_gratis_7_dias',
      entry_price: 17.9,
      utm_source: utms.utm_source || 'direct',
      utm_campaign: utms.utm_campaign || 'none',
    },
    dedupeWindowMs: 5000,
  });

  fireMetaPixel('PageView');
  fireMetaPixel('ViewContent', {
    content_name: 'RAFFROS Landing Page Prévia Grátis',
    content_category: 'SaaS Beleza',
    value: 17.9,
    currency: 'BRL',
  });

  fireGoogleAnalytics('view_item', {
    currency: 'BRL',
    value: 17.9,
    items: [{ item_id: 'raffros_previa_gratis', item_name: 'RAFFROS Prévia Grátis 7 Dias' }],
  });
}

/**
 * Dispara InitiateCheckout / Lead Intent quando a pessoa abre o formulário de prévia grátis.
 */
export function trackPreviewFormStart(triggerSource: string) {
  trackEvent('landing_preview_form_start', {
    eventType: 'click',
    source: 'marketing',
    stepName: 'step_1_segment',
    elementId: triggerSource,
    metadata: {
      trigger: triggerSource,
    },
    dedupeWindowMs: 500,
  });

  fireMetaPixel('InitiateCheckout', {
    content_name: 'Formulário Prévia Grátis RAFFROS',
    content_category: triggerSource,
    value: 17.9,
    currency: 'BRL',
  });

  fireGoogleAnalytics('begin_checkout', {
    currency: 'BRL',
    value: 17.9,
    trigger_source: triggerSource,
  });
}

/**
 * Rastreia avanço entre etapas do formulário multi-step (sem enviar PII).
 */
export function trackPreviewFormStep(stepNumber: number, stepKey: string, segment?: string) {
  trackEvent(`landing_preview_step_${stepNumber}`, {
    eventType: 'click',
    source: 'marketing',
    stepName: stepKey,
    metadata: {
      step: stepNumber,
      segment: segment || undefined,
    },
    dedupeWindowMs: 300,
  });
}

/**
 * Dispara Lead + CompleteRegistration ao finalizar o envio do pedido de prévia gratuita.
 */
export function trackPreviewLeadSubmitted(segment: string) {
  trackEvent('landing_preview_lead_submitted', {
    eventType: 'conversion',
    source: 'marketing',
    stepName: 'lead_submitted',
    metadata: {
      segment,
      offer: 'previa_gratis_7_dias',
      entry_price: 17.9,
    },
    dedupeWindowMs: 2000,
  });

  fireMetaPixel('Lead', {
    content_name: 'Pedido de Prévia Grátis RAFFROS',
    content_category: segment,
    value: 17.9,
    currency: 'BRL',
  });

  fireMetaPixel('CompleteRegistration', {
    content_name: 'Prévia Grátis Solicitada',
    status: 'submitted',
    value: 17.9,
    currency: 'BRL',
  });

  fireGoogleAnalytics('generate_lead', {
    currency: 'BRL',
    value: 17.9,
    segment,
  });
}

/**
 * Rastreia clique no botão de contingência "Chamar no WhatsApp agora".
 */
export function trackPreviewWhatsAppClick(source: string, segment?: string) {
  trackEvent('landing_preview_whatsapp_click', {
    eventType: 'conversion',
    source: 'marketing',
    elementId: source,
    metadata: {
      source,
      segment: segment || undefined,
    },
    dedupeWindowMs: 500,
  });

  fireMetaPixel('Contact', {
    content_name: 'WhatsApp Prévia RAFFROS',
    content_category: segment || source,
  });

  fireGoogleAnalytics('contact', {
    method: 'whatsapp',
    source,
    segment: segment || undefined,
  });
}

/**
 * Monta o link wa.me pré-preenchido com o nome do salão e o segmento escolhido.
 */
export function buildPreviewWhatsAppUrl(businessName: string, segment: string): string {
  const cleanName = businessName.trim() || 'meu salão';
  const cleanSegment = segment.trim() || 'Beleza';
  const message = `Oi! Acabei de pedir minha prévia grátis da RAFFROS na página.\n\nSalão/Studio: ${cleanName}\nÁrea: ${cleanSegment}\n\nQuero ver como fica com as minhas cores para testar os 7 dias grátis!`;
  return `https://wa.me/${RAFFROS_ADS_WHATSAPP}?text=${encodeURIComponent(message)}`;
}
