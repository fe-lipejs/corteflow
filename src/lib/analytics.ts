import { supabase } from '../integrations/supabase/client';
import { getStoredCookiePreferences } from '../components/cookies/CookieConsentBanner';

// Generate or retrieve persistent anonymous visitor ID (non-invasive random token)
function getVisitorId(): string {
  try {
    const STORAGE_KEY = 'cf_visitor_id';
    let visitorId = localStorage.getItem(STORAGE_KEY);
    if (!visitorId) {
      visitorId = 'v_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now().toString(36);
      localStorage.setItem(STORAGE_KEY, visitorId);
    }
    return visitorId;
  } catch {
    return 'v_anon';
  }
}

// Generate or retrieve session ID (expires after 30 min of inactivity or when tab closes)
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

export function getAnalyticsSessionId(scope: string = 'global'): string {
  try {
    const SESSION_KEY = `cf_session_id_${scope}`;
    const LAST_ACTIVE_KEY = `cf_session_ts_${scope}`;
    const now = Date.now();
    const lastActive = Number(sessionStorage.getItem(LAST_ACTIVE_KEY) || 0);
    let sessionId = sessionStorage.getItem(SESSION_KEY);

    if (!sessionId || (lastActive > 0 && now - lastActive > SESSION_TIMEOUT_MS)) {
      sessionId = 's_' + Math.random().toString(36).substring(2, 11) + '_' + now.toString(36);
      sessionStorage.setItem(SESSION_KEY, sessionId);
    }
    sessionStorage.setItem(LAST_ACTIVE_KEY, String(now));
    return sessionId;
  } catch {
    return 's_anon';
  }
}

// Detect device type (aggregated classification, no invasive fingerprinting)
export function getDeviceType(): 'mobile' | 'desktop' | 'tablet' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(ua)) {
    return 'tablet';
  }
  if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

// Detect browser (including Instagram / WhatsApp / TikTok in-app webviews)
export function getBrowser(): string {
  if (typeof navigator === 'undefined') return 'Outro';
  const ua = navigator.userAgent;
  if (/Instagram/i.test(ua)) return 'Instagram App';
  if (/WhatsApp/i.test(ua)) return 'WhatsApp App';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook App';
  if (/TikTok|Bytedance/i.test(ua)) return 'TikTok App';
  if (ua.includes('Firefox')) return 'Firefox';
  if (ua.includes('SamsungBrowser')) return 'Samsung Internet';
  if (ua.includes('Opera') || ua.includes('OPR')) return 'Opera';
  if (ua.includes('Trident')) return 'Internet Explorer';
  if (ua.includes('Edge') || ua.includes('Edg/')) return 'Edge';
  if (ua.includes('Chrome')) return 'Chrome';
  if (ua.includes('Safari')) return 'Safari';
  return 'Outro';
}

// Detect OS (accurate iOS / Android / Windows / macOS detection)
export function getOS(): string {
  if (typeof navigator === 'undefined') return 'Outro';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Android/i.test(ua)) return 'Android';
  if (/Win/i.test(ua)) return 'Windows';
  if (/Mac/i.test(ua)) {
    if (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1) {
      return 'iOS';
    }
    return 'macOS';
  }
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Outro';
}

// Parse UTM parameters from URL (persisted across session)
const SESSION_UTM_KEY = 'cf_session_utms_v1';
const SESSION_ORIGIN_KEY = 'cf_session_origin_v1';

function getUTMParams(): {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  fbclid?: string;
  gclid?: string;
  ttclid?: string;
} {
  if (typeof window === 'undefined') return {};
  let stored: Record<string, string | undefined> = {};
  try {
    const raw = sessionStorage.getItem(SESSION_UTM_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = {};
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const merged = {
      utm_source: params.get('utm_source') || stored.utm_source || undefined,
      utm_medium: params.get('utm_medium') || stored.utm_medium || undefined,
      utm_campaign: params.get('utm_campaign') || stored.utm_campaign || undefined,
      fbclid: params.get('fbclid') || stored.fbclid || undefined,
      gclid: params.get('gclid') || stored.gclid || undefined,
      ttclid: params.get('ttclid') || stored.ttclid || undefined,
    };
    sessionStorage.setItem(SESSION_UTM_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return stored;
  }
}

/**
 * Detecta com precisão de onde veio o visitante (Instagram Bio/Ads/App, WhatsApp, Facebook/Meta, TikTok, Google, Direto).
 * Persiste na sessão para não perder a atribuição durante a navegação.
 */
export function detectTrafficOrigin(): string {
  if (typeof window === 'undefined') return 'Direto';

  try {
    const cached = sessionStorage.getItem(SESSION_ORIGIN_KEY);
    const params = new URLSearchParams(window.location.search);
    const hasFreshQuery =
      params.has('utm_source') || params.has('fbclid') || params.has('gclid') || params.has('ttclid');
    if (cached && !hasFreshQuery) {
      return cached;
    }
  } catch {
    // ignore storage restriction
  }

  const utm = getUTMParams();
  const utmSrc = (utm.utm_source || '').toLowerCase();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const ref = (typeof document !== 'undefined' ? document.referrer : '').toLowerCase();

  let origin = 'Direto';

  if (
    utmSrc === 'ig' ||
    utmSrc.includes('instagram') ||
    utmSrc.includes('insta') ||
    /Instagram/i.test(ua) ||
    ref.includes('instagram.com')
  ) {
    origin = 'Instagram';
  } else if (
    utmSrc === 'wa' ||
    utmSrc === 'wpp' ||
    utmSrc.includes('whatsapp') ||
    /WhatsApp/i.test(ua) ||
    ref.includes('whatsapp.com') ||
    ref.includes('wa.me')
  ) {
    origin = 'WhatsApp';
  } else if (
    utmSrc === 'fb' ||
    utmSrc.includes('facebook') ||
    utmSrc.includes('meta') ||
    /FBAN|FBAV|FB_IAB/i.test(ua) ||
    ref.includes('facebook.com') ||
    ref.includes('fb.com')
  ) {
    origin = 'Facebook / Meta';
  } else if (
    utmSrc === 'tt' ||
    utmSrc.includes('tiktok') ||
    Boolean(utm.ttclid) ||
    /TikTok|Bytedance/i.test(ua) ||
    ref.includes('tiktok.com')
  ) {
    origin = 'TikTok';
  } else if (
    utmSrc.includes('google') ||
    utmSrc.includes('gads') ||
    Boolean(utm.gclid) ||
    ref.includes('google.')
  ) {
    origin = 'Google';
  } else if (utmSrc.includes('youtube') || utmSrc === 'yt' || ref.includes('youtube.com') || ref.includes('youtu.be')) {
    origin = 'YouTube';
  } else if (Boolean(utm.fbclid)) {
    origin = 'Instagram';
  } else if (utmSrc) {
    origin = utm.utm_source || 'Outros';
  } else if (ref) {
    try {
      const refHost = new URL(ref).hostname.toLowerCase();
      const curHost = window.location.hostname.toLowerCase();
      if (refHost && refHost !== curHost && refHost !== 'localhost' && refHost !== '127.0.0.1') {
        origin = refHost.replace(/^www\./, '');
      }
    } catch {
      origin = 'Direto';
    }
  }

  try {
    sessionStorage.setItem(SESSION_ORIGIN_KEY, origin);
  } catch {
    // ignore
  }

  return origin;
}

// Sanitize metadata to guarantee LGPD compliance (strip any accidental PII keys)
const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'senha',
  'phone',
  'telefone',
  'whatsapp',
  'email',
  'cpf',
  'card',
  'card_number',
  'cvv',
  'customer_name',
  'client_name',
  'notes',
  'observacoes',
  'address_full',
]);

function sanitizeMetadata(meta?: Record<string, any>): Record<string, any> {
  if (!meta || typeof meta !== 'object') return {};
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_METADATA_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === 'string' && v.length > 160) {
      clean[k] = v.slice(0, 160);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export type AnalyticsSource = 'portal' | 'admin' | 'marketing';

export interface TrackEventOptions {
  eventType?: 'page_view' | 'click' | 'conversion';
  source?: AnalyticsSource;
  pagePath?: string;
  pageTitle?: string;
  metadata?: Record<string, any>;
  tenantId?: string | null;
  userId?: string | null;
  userRole?: string | null;
  bookingId?: string | null;
  stepName?: string | null;
  durationMs?: number | null;
  elementId?: string | null;
  dedupeWindowMs?: number;
}

// Anti-duplication map for React StrictMode & rapid double-renders
const recentEventTimestamps = new Map<string, number>();

/**
 * Send an analytics event to Supabase asynchronously (fire-and-forget, non-blocking)
 */
export async function trackEvent(eventName: string, options: TrackEventOptions = {}) {
  try {
    if (typeof window === 'undefined') return;

    // Respect LGPD cookie preferences if explicitly rejected by visitor on marketing pages
    const prefs = getStoredCookiePreferences();
    if (prefs && prefs.statistics === false && (!options.source || options.source === 'marketing')) {
      return;
    }

    const {
      eventType = 'click',
      source = options.tenantId
        ? window.location.pathname.startsWith('/admin') || window.location.pathname.startsWith('/app')
          ? 'admin'
          : 'portal'
        : 'marketing',
      pagePath = window.location.pathname,
      pageTitle = document.title,
      metadata = {},
      tenantId = null,
      userId = null,
      userRole = null,
      bookingId = null,
      stepName = null,
      durationMs = null,
      elementId = null,
      dedupeWindowMs = eventType === 'page_view' ? 1800 : 350,
    } = options;

    // Do not record Super Admin /platform activity as marketing traffic
    if (!tenantId && pagePath.startsWith('/platform')) {
      return;
    }

    const sessionScope = tenantId ? `${source}_${tenantId}` : source;
    const session_id = getAnalyticsSessionId(sessionScope);

    // Deduplication check
    const dedupeKey = `${session_id}:${eventName}:${pagePath}:${stepName || ''}:${elementId || ''}`;
    const now = Date.now();
    const prevTs = recentEventTimestamps.get(dedupeKey);
    if (prevTs && now - prevTs < dedupeWindowMs) {
      return;
    }
    recentEventTimestamps.set(dedupeKey, now);

    const utm = getUTMParams();
    const trafficOrigin = detectTrafficOrigin();
    const visitor_id = getVisitorId();
    const device_type = getDeviceType();
    const browser = getBrowser();
    const os = getOS();
    const screen_resolution = `${window.screen.width}x${window.screen.height}`;
    let referrer = trafficOrigin;
    try {
      if (document.referrer) {
        const refHost = new URL(document.referrer, window.location.origin).hostname;
        if (refHost && refHost !== window.location.hostname) {
          referrer = refHost;
        }
      }
    } catch {
      referrer = trafficOrigin;
    }

    const enrichedMeta = sanitizeMetadata({
      ...metadata,
      traffic_origin: trafficOrigin,
    });

    const payload: Record<string, any> = {
      visitor_id,
      session_id,
      event_type: eventType,
      event_name: eventName,
      source,
      page_path: pagePath,
      page_title: pageTitle,
      referrer,
      utm_source: utm.utm_source || (trafficOrigin !== 'Direto' ? trafficOrigin : null),
      utm_medium: utm.utm_medium || null,
      utm_campaign: utm.utm_campaign || null,
      device_type,
      browser,
      os,
      screen_resolution,
      metadata: enrichedMeta,
      tenant_id: tenantId || null,
      user_id: userId || null,
      user_role: userRole || null,
      booking_id: bookingId || null,
      step_name: stepName || null,
      duration_ms: durationMs != null ? Math.round(Math.max(0, durationMs)) : null,
      element_id: elementId || null,
      created_at: new Date().toISOString(),
    };

    supabase
      .from('analytics_events')
      .insert(payload)
      .then(({ error }) => {
        if (error) {
          console.debug('[Raffros Analytics]', error.message);
        }
      });
  } catch {
    // Fail silently so user experience is never affected
  }
}

/**
 * Track a page view
 */
export function trackPageView(pagePath?: string, metadata?: Record<string, any>) {
  trackEvent('view_page', {
    eventType: 'page_view',
    pagePath: pagePath || window.location.pathname,
    pageTitle: document.title,
    metadata,
  });
}

/**
 * Active Dwell Time Tracker (excludes periods of inactivity > 60s)
 */
export class ActiveDwellTracker {
  private lastTick: number = Date.now();
  private lastInteraction: number = Date.now();
  private accumulatedMs: number = 0;
  private isIdle: boolean = false;
  private readonly idleThresholdMs: number;

  constructor(idleThresholdMs = 60000) {
    this.idleThresholdMs = idleThresholdMs;
  }

  public recordInteraction = () => {
    const now = Date.now();
    if (!this.isIdle && document.visibilityState === 'visible') {
      const delta = now - this.lastTick;
      if (delta > 0 && delta < this.idleThresholdMs) {
        this.accumulatedMs += delta;
      }
    }
    this.isIdle = false;
    this.lastInteraction = now;
    this.lastTick = now;
  };

  public getActiveDurationMs(): number {
    const now = Date.now();
    if (!this.isIdle && document.visibilityState === 'visible') {
      const sinceInteraction = now - this.lastInteraction;
      if (sinceInteraction <= this.idleThresholdMs) {
        const delta = now - this.lastTick;
        if (delta > 0) {
          this.accumulatedMs += delta;
        }
      } else {
        this.isIdle = true;
      }
    }
    this.lastTick = now;
    return Math.round(this.accumulatedMs);
  }

  public reset(): number {
    const total = this.getActiveDurationMs();
    this.accumulatedMs = 0;
    this.lastTick = Date.now();
    this.lastInteraction = Date.now();
    this.isIdle = false;
    return total;
  }
}
