import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './locales/i18n';
import AppRoutes from './routes';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { RealtimeProvider } from './contexts/RealtimeContext';
import { IOSStatusBarShield } from './components/ui/IOSStatusBarShield';
import { initLiquidGlassInteractions } from './lib/liquidGlassInteractions';

// Inicializa física interativa do Liquid Glass iOS 26 (toque, micro-arraste elástico e gelatina)
initLiquidGlassInteractions();

// Configura a Safe Area superior SOMENTE quando o app está instalado no iPhone (PWA standalone).
// No site aberto pelo navegador (Desktop, Android ou iPhone Safari), permanece 0px normalmente.
if (typeof window !== 'undefined') {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as any).standalone);
  if (isIOS && isStandalone) {
    document.documentElement.setAttribute('data-ios-standalone', 'true');
    document.documentElement.style.setProperty(
      '--app-safe-top',
      'max(env(safe-area-inset-top, 0px), 66px)'
    );
  } else {
    document.documentElement.removeAttribute('data-ios-standalone');
    document.documentElement.style.setProperty('--app-safe-top', '0px');
  }
}

// Registrar Service Worker para PWA (tanto em Dev quanto em Prod para habilitar o prompt nativo do Chrome)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/service-worker.js')
      .catch((err) => {
        console.warn('Erro ao registrar ServiceWorker do PWA:', err);
      });
  });
}

const isNetworkFailure = (error: any) => {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed')
  );
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Falhas de rede (4G oscilando / rota bloqueada): tenta de novo com backoff
      retry: (failureCount, error) => (isNetworkFailure(error) ? failureCount < 4 : failureCount < 2),
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
    },
    mutations: {
      // Mutations (ex.: criar agendamento) NÃO são repetidas automaticamente para evitar duplicidade
      retry: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <IOSStatusBarShield />
        <AuthProvider>
          <RealtimeProvider>
            <AppRoutes />
          </RealtimeProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);

