/**
 * Interações do Liquid Glass (estilo iOS 26 / iPhone 17) para botões circulares
 * `.liquid-glass-close` e `.liquid-glass-close-dark`.
 *
 * - Ao tocar: adiciona `lg-pressed` (a gota de vidro incha com mola e acende a franja prismática)
 * - Ao mover/arrastar o dedo: o reflexo de luz (--lg-x / --lg-y), a refração (--lg-angle) e um
 *   deslocamento elástico líquido (--lg-tx / --lg-ty + leve alongamento --lg-sx / --lg-sy)
 *   acompanham o polegar como uma lente de água real do iOS 26
 * - Ao soltar: volta com balanço de gelatina (`lg-release`) e limpa os estilos inline
 *
 * Usa delegação de eventos no document, funcionando em todos os botões (inclusive portais e modais).
 */

const LIQUID_GLASS_SELECTOR = '.liquid-glass-close, .liquid-glass-close-dark';
const RELEASE_ANIMATION_MS = 650;
const MAX_PULL_PX = 4.5;

let initialized = false;

export function initLiquidGlassInteractions(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  let activeElement: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  const releaseTimers = new WeakMap<HTMLElement, number>();

  const updatePointerPhysics = (el: HTMLElement, clientX: number, clientY: number, isMove: boolean) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const x = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((clientY - rect.top) / rect.height) * 100));
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const angle = (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI + 90;

    el.style.setProperty('--lg-x', `${x.toFixed(1)}%`);
    el.style.setProperty('--lg-y', `${y.toFixed(1)}%`);
    el.style.setProperty('--lg-angle', `${angle.toFixed(1)}deg`);

    if (isMove) {
      const dx = clientX - startX;
      const dy = clientY - startY;
      // Amortecimento suave tipo gota líquida (até ±4.5px) + leve alongamento elástico na direção do arraste
      const tx = Math.max(-MAX_PULL_PX, Math.min(MAX_PULL_PX, dx * 0.18));
      const ty = Math.max(-MAX_PULL_PX, Math.min(MAX_PULL_PX, dy * 0.18));
      const stretchX = 1.16 + Math.min(0.05, Math.abs(tx) * 0.011) - Math.min(0.03, Math.abs(ty) * 0.006);
      const stretchY = 1.16 + Math.min(0.05, Math.abs(ty) * 0.011) - Math.min(0.03, Math.abs(tx) * 0.006);

      el.style.setProperty('--lg-tx', `${tx.toFixed(2)}px`);
      el.style.setProperty('--lg-ty', `${ty.toFixed(2)}px`);
      el.style.setProperty('--lg-sx', stretchX.toFixed(3));
      el.style.setProperty('--lg-sy', stretchY.toFixed(3));
    } else {
      el.style.setProperty('--lg-tx', '0px');
      el.style.setProperty('--lg-ty', '0px');
      el.style.setProperty('--lg-sx', '1.16');
      el.style.setProperty('--lg-sy', '1.16');
    }
  };

  const clearPointerPhysics = (el: HTMLElement) => {
    el.style.removeProperty('--lg-x');
    el.style.removeProperty('--lg-y');
    el.style.removeProperty('--lg-angle');
    el.style.removeProperty('--lg-tx');
    el.style.removeProperty('--lg-ty');
    el.style.removeProperty('--lg-sx');
    el.style.removeProperty('--lg-sy');
  };

  const releaseActive = () => {
    const el = activeElement;
    if (!el) return;
    activeElement = null;

    el.classList.remove('lg-pressed');
    el.classList.remove('lg-release');
    el.style.removeProperty('--lg-tx');
    el.style.removeProperty('--lg-ty');
    el.style.removeProperty('--lg-sx');
    el.style.removeProperty('--lg-sy');

    // Força reflow para reiniciar a animação de gelatina em toques seguidos
    void el.offsetWidth;
    el.classList.add('lg-release');

    const previousTimer = releaseTimers.get(el);
    if (previousTimer) window.clearTimeout(previousTimer);

    const timer = window.setTimeout(() => {
      el.classList.remove('lg-release');
      clearPointerPhysics(el);
      releaseTimers.delete(el);
    }, RELEASE_ANIMATION_MS);
    releaseTimers.set(el, timer);
  };

  document.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      const target = event.target as Element | null;
      const el = (target && typeof target.closest === 'function'
        ? target.closest(LIQUID_GLASS_SELECTOR)
        : null) as HTMLElement | null;

      if (!el) return;
      if ((el as HTMLButtonElement).disabled) return;

      if (activeElement && activeElement !== el) {
        releaseActive();
      }

      const previousTimer = releaseTimers.get(el);
      if (previousTimer) {
        window.clearTimeout(previousTimer);
        releaseTimers.delete(el);
      }

      activeElement = el;
      startX = event.clientX;
      startY = event.clientY;
      el.classList.remove('lg-release');
      updatePointerPhysics(el, event.clientX, event.clientY, false);
      el.classList.add('lg-pressed');
    },
    { passive: true }
  );

  document.addEventListener(
    'pointermove',
    (event: PointerEvent) => {
      if (!activeElement) return;
      updatePointerPhysics(activeElement, event.clientX, event.clientY, true);
    },
    { passive: true }
  );

  document.addEventListener('pointerup', releaseActive, { passive: true });
  document.addEventListener('pointercancel', releaseActive, { passive: true });
  window.addEventListener('blur', releaseActive);

  // No Safari do iPhone, o estado :active só ativa se houver um listener de touchstart
  document.addEventListener('touchstart', () => {}, { passive: true });
}
