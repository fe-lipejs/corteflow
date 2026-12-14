import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { trackEvent } from '../lib/analytics';

/**
 * useAttentionTracker
 * Rastreia comportamento real dos visitantes na nova Landing Page:
 * - Tempo ativo na aba (desconta aba em segundo plano)
 * - Marcos de permanência (5s, 15s, 30s, 60s, 180s)
 * - Profundidade máxima de rolagem (25%, 50%, 75%, 90%)
 * - Visualização real de cada seção (`section_view` após >= 800ms visível)
 * - Tempo gasto em cada seção (`data-section`) e seção exata onde saiu (`session_exit`)
 */
export function useAttentionTracker() {
  const location = useLocation();
  const activeSecondsRef = useRef(0);
  const maxScrollRef = useRef(0);
  const currentSectionRef = useRef<string>('hero');
  const sectionTimesRef = useRef<Record<string, number>>({});
  const viewedSectionsRef = useRef<Set<string>>(new Set(['hero']));
  const sectionTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const milestonesReachedRef = useRef<Set<number>>(new Set());
  const scrollMilestonesReachedRef = useRef<Set<number>>(new Set());
  const lastSentExitSecondsRef = useRef<number>(0);

  useEffect(() => {
    activeSecondsRef.current = 0;
    maxScrollRef.current = 0;
    currentSectionRef.current = 'hero';
    sectionTimesRef.current = { hero: 0 };
    viewedSectionsRef.current = new Set(['hero']);
    sectionTimersRef.current = {};
    milestonesReachedRef.current = new Set();
    scrollMilestonesReachedRef.current = new Set();
    lastSentExitSecondsRef.current = 0;

    let isTabActive = document.visibilityState === 'visible';

    // Registra a 1ª seção (Hero) logo na entrada
    trackEvent('section_view', {
      eventType: 'page_view',
      source: 'marketing',
      stepName: 'hero',
      elementId: 'section_hero',
      metadata: { section: 'hero' },
      dedupeWindowMs: 5000,
    });

    const flushSessionSnapshot = (reason: string) => {
      const totalSec = activeSecondsRef.current;
      if (totalSec <= 0 || totalSec === lastSentExitSecondsRef.current) return;
      lastSentExitSecondsRef.current = totalSec;

      trackEvent('session_exit', {
        eventType: 'click',
        source: 'marketing',
        stepName: currentSectionRef.current,
        durationMs: totalSec * 1000,
        metadata: {
          reason,
          total_seconds: totalSec,
          max_scroll: maxScrollRef.current,
          exit_section: currentSectionRef.current,
          section_breakdown: { ...sectionTimesRef.current },
        },
        dedupeWindowMs: 800,
      });
    };

    const handleVisibilityChange = () => {
      isTabActive = document.visibilityState === 'visible';
      // Crucial no iPhone (iOS Safari / Instagram WebView): ao fechar ou voltar pro Instagram,
      // visibilitychange -> 'hidden' dispara de forma confiável mesmo quando beforeunload não roda.
      if (!isTabActive) {
        flushSessionSnapshot('visibility_hidden');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 1. Contador de Tempo Ativo por Segundo
    const interval = setInterval(() => {
      if (!isTabActive) return;

      activeSecondsRef.current += 1;
      const sec = activeSecondsRef.current;

      const cur = currentSectionRef.current || 'hero';
      sectionTimesRef.current[cur] = (sectionTimesRef.current[cur] || 0) + 1;

      const milestones = [5, 15, 30, 60, 180];
      for (const m of milestones) {
        if (sec >= m && !milestonesReachedRef.current.has(m)) {
          milestonesReachedRef.current.add(m);
          trackEvent(`dwell_${m}s`, {
            eventType: 'click',
            source: 'marketing',
            stepName: cur,
            durationMs: m * 1000,
            metadata: {
              active_seconds: m,
              current_section: cur,
              max_scroll: maxScrollRef.current,
            },
          });
        }
      }
    }, 1000);

    // 2. Rastreamento de Profundidade de Scroll
    const handleScroll = () => {
      const h = document.documentElement;
      const b = document.body;
      const denom = Math.max(1, (h.scrollHeight || b.scrollHeight) - h.clientHeight);
      const scrollPercent = Math.min(
        100,
        Math.max(0, Math.round(((h.scrollTop || b.scrollTop) / denom) * 100) || 0)
      );

      if (scrollPercent > maxScrollRef.current) {
        maxScrollRef.current = scrollPercent;
      }

      const scrollMilestones = [25, 50, 75, 90];
      for (const sm of scrollMilestones) {
        if (scrollPercent >= sm && !scrollMilestonesReachedRef.current.has(sm)) {
          scrollMilestonesReachedRef.current.add(sm);
          trackEvent(`scroll_depth_${sm}`, {
            eventType: 'click',
            source: 'marketing',
            stepName: currentSectionRef.current,
            metadata: {
              depth_percent: sm,
              active_seconds: activeSecondsRef.current,
              current_section: currentSectionRef.current,
            },
          });
        }
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });

    // 3. IntersectionObserver para medir exatamente quais seções foram vistas (>= 800ms) e onde está o olhar
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const secId =
              entry.target.getAttribute('data-section') ||
              entry.target.id ||
              'hero';

            if (entry.isIntersecting) {
              currentSectionRef.current = secId;
              if (!viewedSectionsRef.current.has(secId) && !sectionTimersRef.current[secId]) {
                sectionTimersRef.current[secId] = setTimeout(() => {
                  viewedSectionsRef.current.add(secId);
                  delete sectionTimersRef.current[secId];
                  trackEvent('section_view', {
                    eventType: 'page_view',
                    source: 'marketing',
                    stepName: secId,
                    elementId: `section_${secId}`,
                    metadata: {
                      section: secId,
                      active_seconds: activeSecondsRef.current,
                    },
                    dedupeWindowMs: 4000,
                  });
                }, 800);
              }
            } else if (sectionTimersRef.current[secId]) {
              clearTimeout(sectionTimersRef.current[secId]);
              delete sectionTimersRef.current[secId];
            }
          }
        },
        { threshold: 0.32 }
      );

      const sections = document.querySelectorAll('[data-section], section[id]');
      sections.forEach((sec) => observer?.observe(sec));
    }

    const handlePageExit = () => flushSessionSnapshot('page_exit');
    window.addEventListener('beforeunload', handlePageExit);
    window.addEventListener('pagehide', handlePageExit);

    return () => {
      clearInterval(interval);
      Object.values(sectionTimersRef.current).forEach(clearTimeout);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('beforeunload', handlePageExit);
      window.removeEventListener('pagehide', handlePageExit);
      if (observer) observer.disconnect();
      flushSessionSnapshot('unmount');
    };
  }, [location.pathname]);
}
