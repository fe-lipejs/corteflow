import { useEffect } from 'react';

let activeLocks = 0;
let savedScrollY = 0;
let savedHtmlOverflow = '';
let savedHtmlOverscroll = '';
let savedBodyOverflow = '';
let savedBodyOverscroll = '';
let savedBodyPosition = '';
let savedBodyTop = '';
let savedBodyLeft = '';
let savedBodyRight = '';
let savedBodyWidth = '';

/**
 * Bloqueia 100% o scroll da página de fundo (inclusive no iPhone / iOS Safari e WebView do Instagram)
 * enquanto qualquer modal, drawer, menu ou sheet estiver aberto, mantendo habilitado apenas o scroll
 * interno do próprio modal. Restaura a posição exata de scroll ao fechar sem salto visual.
 */
export function useLockBodyScroll(locked: boolean = true) {
  useEffect(() => {
    if (!locked || typeof document === 'undefined' || typeof window === 'undefined') return;

    const html = document.documentElement;
    const body = document.body;

    if (activeLocks === 0) {
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      savedHtmlOverflow = html.style.overflow;
      savedHtmlOverscroll = html.style.overscrollBehavior;
      savedBodyOverflow = body.style.overflow;
      savedBodyOverscroll = body.style.overscrollBehavior;
      savedBodyPosition = body.style.position;
      savedBodyTop = body.style.top;
      savedBodyLeft = body.style.left;
      savedBodyRight = body.style.right;
      savedBodyWidth = body.style.width;

      html.style.overflow = 'hidden';
      html.style.overscrollBehavior = 'none';
      body.style.overflow = 'hidden';
      body.style.overscrollBehavior = 'none';
      body.style.position = 'fixed';
      body.style.top = `-${savedScrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    }

    activeLocks += 1;

    return () => {
      activeLocks = Math.max(0, activeLocks - 1);
      if (activeLocks === 0) {
        html.style.overflow = savedHtmlOverflow;
        html.style.overscrollBehavior = savedHtmlOverscroll;
        body.style.overflow = savedBodyOverflow;
        body.style.overscrollBehavior = savedBodyOverscroll;
        body.style.position = savedBodyPosition;
        body.style.top = savedBodyTop;
        body.style.left = savedBodyLeft;
        body.style.right = savedBodyRight;
        body.style.width = savedBodyWidth;

        window.scrollTo(0, savedScrollY);
      }
    };
  }, [locked]);
}
