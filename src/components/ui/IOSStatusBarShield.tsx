import { useEffect } from 'react';

/**
 * Faixa opaca e fixa cobrindo apenas a área da barra de status (relógio / bateria).
 *
 * No iOS 26, o Safari desfoca o conteúdo que passa por baixo da barra de status.
 * Quando há um elemento fixo e opaco encostado no topo, o Safari usa a cor desse
 * elemento em vez de desfocar a página. Em Android/desktop a altura é 0 (não aparece).
 *
 * Cor padrão: var(--theme-bg). Páginas podem ajustar com `useIOSStatusBarColor`.
 */
export function IOSStatusBarShield() {
  return <div aria-hidden="true" className="ios-status-shield" />;
}

/**
 * Define a cor da faixa da barra de status enquanto a página estiver montada.
 * @param background cor sólida de fundo (ex.: '#121215'). Se omitida, usa var(--theme-bg).
 * @param tint camada translúcida opcional sobre o fundo (ex.: a cor do vidro do cabeçalho),
 *             para a faixa combinar exatamente com o cabeçalho logo abaixo.
 */
export function useIOSStatusBarColor(background?: string | null, tint?: string | null) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    const previousBg = root.style.getPropertyValue('--ios-status-bg');
    const previousTint = root.style.getPropertyValue('--ios-status-tint');

    if (background) {
      root.style.setProperty('--ios-status-bg', background);
    } else {
      root.style.removeProperty('--ios-status-bg');
    }

    if (tint) {
      root.style.setProperty('--ios-status-tint', tint);
    } else {
      root.style.removeProperty('--ios-status-tint');
    }

    return () => {
      if (previousBg) {
        root.style.setProperty('--ios-status-bg', previousBg);
      } else {
        root.style.removeProperty('--ios-status-bg');
      }

      if (previousTint) {
        root.style.setProperty('--ios-status-tint', previousTint);
      } else {
        root.style.removeProperty('--ios-status-tint');
      }
    };
  }, [background, tint]);
}
