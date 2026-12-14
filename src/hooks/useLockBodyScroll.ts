import { useEffect } from 'react';

const activeLocks = new Set<symbol>();
let lockedScrollY = 0;

/**
 * Trava o scroll da página de fundo de forma segura quando modais/drawers/sheets estão abertos,
 * mantendo um registro por Symbol para suportar múltiplos overlays simultâneos sem deixar
 * o scroll travado permanentemente ao fechar um deles.
 */
export function useLockBodyScroll(isLocked: boolean) {
  useEffect(() => {
    if (!isLocked) return;

    const lockId = Symbol('body-scroll-lock');
    const wasEmpty = activeLocks.size === 0;
    activeLocks.add(lockId);

    if (wasEmpty && typeof window !== 'undefined' && typeof document !== 'undefined') {
      lockedScrollY = window.scrollY || window.pageYOffset || 0;
      const docEl = document.documentElement;
      const body = document.body;

      docEl.setAttribute('data-scroll-locked', 'true');
      docEl.style.overflow = 'hidden';
      docEl.style.overscrollBehavior = 'none';
      body.style.overflow = 'hidden';
      body.style.overscrollBehavior = 'none';
      body.style.position = 'fixed';
      body.style.top = `-${lockedScrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    }

    return () => {
      activeLocks.delete(lockId);

      if (activeLocks.size === 0 && typeof window !== 'undefined' && typeof document !== 'undefined') {
        const docEl = document.documentElement;
        const body = document.body;

        docEl.removeAttribute('data-scroll-locked');
        docEl.style.overflow = '';
        docEl.style.overscrollBehavior = '';
        body.style.overflow = '';
        body.style.overscrollBehavior = '';
        body.style.position = '';
        body.style.top = '';
        body.style.left = '';
        body.style.right = '';
        body.style.width = '';

        window.scrollTo(0, lockedScrollY);
      }
    };
  }, [isLocked]);
}
