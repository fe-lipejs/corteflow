import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';

// ─── Brand Accent ─────────────────────────────────────────────────────────────
export const DEFAULT_ACCENT = '#FF1E8A';

// Cores laranja/rosa antigas que eram o padrão do sistema. Tenants que ainda têm
// esses valores salvos em custom_palette passam a usar o novo accent padrão (#FF1E8A).
const LEGACY_DEFAULT_ACCENTS = ['#FD6500', '#DE870D', '#FF9D2E', '#FF5C95'];

export function normalizeAccentColor(hex?: string | null): string | undefined {
  if (!hex) return hex ?? undefined;
  return LEGACY_DEFAULT_ACCENTS.includes(hex.toUpperCase()) ? DEFAULT_ACCENT : hex;
}

// ─── Theme Token Interface ────────────────────────────────────────────────────
export interface ThemeTokens {
  id: string;
  name: string;
  description: string;

  // Backgrounds
  bg: string;
  bgCard: string;
  bgInput: string;
  bgSidebar: string;
  bgHover: string;
  bgOverlay: string;
  bgGlass: string;

  // Text
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  // Accent / Brand
  accent: string;
  accentLight: string;
  accentMuted: string;
  accentGradient: string;
  accentHover: string;

  // Borders
  border: string;
  borderHover: string;
  borderActive: string;

  // Buttons
  btnPrimaryBg: string;
  btnPrimaryText: string;
  btnPrimaryHover: string;
  btnOutlineBorder: string;
  btnOutlineText: string;
  btnOutlineHoverBg: string;

  // Calendar
  calendarActiveBg: string;
  calendarActiveText: string;
  calendarAvailableBg: string;
  calendarUnavailableBg: string;

  // Inputs
  inputBg: string;
  inputBorder: string;
  inputFocusBorder: string;
  inputPlaceholder: string;
  inputText: string;

  // Cards / Glass
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  glassBlur: string;

  // Sidebar specific
  sidebarBg: string;
  sidebarBorder: string;
  sidebarHover: string;
  sidebarActiveItemBg: string;
  sidebarActiveItemText: string;

  // Status
  success: string;
  warning: string;
  error: string;
  info: string;

  // Shadows
  shadowSm: string;
  shadowMd: string;
  shadowLg: string;
  shadowAccent: string;

  // Typography
  fontSans: string;
  fontSerif: string;

  // Misc
  skeletonBase: string;
  skeletonShimmer: string;
  scrollbarThumb: string;
  scrollbarTrack: string;
}

// ─── Theme Presets ────────────────────────────────────────────────────────────

export const THEME_CLASSIC: ThemeTokens = {
  id: 'classic',
  name: 'Barbearia Clássica',
  description: 'Escuro, com dourado e navalha',

  bg: '#1A1714',
  bgCard: 'rgba(37, 33, 24, 0.8)',
  bgInput: '#1A1714',
  bgSidebar: '#141210',
  bgHover: '#1E1B17',
  bgOverlay: 'rgba(0, 0, 0, 0.6)',
  bgGlass: 'rgba(37, 33, 24, 0.7)',

  textPrimary: '#FFFFFF',
  textSecondary: '#A09888',
  textMuted: '#666666',
  textInverse: '#1A1714',

  accent: '#C9963B',
  accentLight: '#E8B86D',
  accentMuted: 'rgba(201, 150, 59, 0.15)',
  accentGradient: 'linear-gradient(135deg, #C9963B, #C9963B)',
  accentHover: '#D9A64B',

  border: '#2A2520',
  borderHover: '#3A3530',
  borderActive: '#C9963B',

  btnPrimaryBg: 'linear-gradient(135deg, #C9963B, #C9963B)',
  btnPrimaryText: '#1A1714',
  btnPrimaryHover: 'none',
  btnOutlineBorder: '#2A2520',
  btnOutlineText: '#FFFFFF',
  btnOutlineHoverBg: 'rgba(201, 150, 59, 0.1)',

  calendarActiveBg: '#C9963B',
  calendarActiveText: '#1A1714',
  calendarAvailableBg: 'rgba(201, 150, 59, 0.1)',
  calendarUnavailableBg: 'rgba(255, 255, 255, 0.03)',

  inputBg: '#1A1714',
  inputBorder: '#2A2520',
  inputFocusBorder: '#C9963B',
  inputPlaceholder: '#666666',
  inputText: '#FFFFFF',

  cardBg: 'rgba(37, 33, 24, 0.8)',
  cardBorder: '#3A3530',
  cardShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
  glassBlur: '12px',

  sidebarBg: 'rgba(20, 18, 16, 0.8)',
  sidebarBorder: '#2A2520',
  sidebarHover: '#1E1B17',
  sidebarActiveItemBg: '#C9963B',
  sidebarActiveItemText: '#1A1714',

  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',

  shadowSm: '0 1px 2px rgba(0, 0, 0, 0.3)',
  shadowMd: '0 4px 6px rgba(0, 0, 0, 0.3)',
  shadowLg: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
  shadowAccent: 'none',

  fontSans: "'Plus Jakarta Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontSerif: "'Playfair Display', Georgia, serif",

  skeletonBase: '#252118',
  skeletonShimmer: '#3A3530',
  scrollbarThumb: '#3A3530',
  scrollbarTrack: '#1A1714',
};

export const THEME_NOIR: ThemeTokens = {
  id: 'noir',
  name: 'Noir',
  description: 'Preto absoluto com rosa',

  bg: '#09090b', // zinc-950
  bgCard: 'rgba(24, 24, 27, 0.9)', // zinc-900
  bgInput: '#18181b', // zinc-900
  bgSidebar: '#09090b',
  bgHover: '#27272a', // zinc-800
  bgOverlay: 'rgba(0, 0, 0, 0.7)',
  bgGlass: 'rgba(24, 24, 27, 0.85)',

  textPrimary: '#FFFFFF',
  textSecondary: '#a1a1aa', // zinc-400
  textMuted: '#71717a', // zinc-500
  textInverse: '#09090b',

  accent: '#FF1E8A',
  accentLight: '#FF4DA3',
  accentMuted: 'rgba(255, 30, 138, 0.12)',
  accentGradient: 'linear-gradient(135deg, #FF1E8A, #FF1E8A)',
  accentHover: '#E01177',

  border: '#27272a', // zinc-800
  borderHover: '#3f3f46', // zinc-700
  borderActive: '#FF1E8A',

  btnPrimaryBg: 'linear-gradient(135deg, #FF1E8A, #FF1E8A)',
  btnPrimaryText: '#FFFFFF',
  btnPrimaryHover: 'none',
  btnOutlineBorder: '#27272a',
  btnOutlineText: '#FFFFFF',
  btnOutlineHoverBg: 'rgba(255, 30, 138, 0.08)',

  calendarActiveBg: '#FF1E8A',
  calendarActiveText: '#FFFFFF',
  calendarAvailableBg: 'rgba(255, 30, 138, 0.08)',
  calendarUnavailableBg: 'rgba(255, 255, 255, 0.03)',

  inputBg: '#18181b',
  inputBorder: '#27272a',
  inputFocusBorder: '#FF1E8A',
  inputPlaceholder: '#71717a',
  inputText: '#FFFFFF',

  cardBg: 'rgba(24, 24, 27, 0.9)',
  cardBorder: '#27272a',
  cardShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
  glassBlur: '16px',

  sidebarBg: 'rgba(9, 9, 11, 0.9)',
  sidebarBorder: '#27272a',
  sidebarHover: '#18181b',
  sidebarActiveItemBg: '#FF1E8A',
  sidebarActiveItemText: '#FFFFFF',

  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',

  shadowSm: '0 1px 2px rgba(0, 0, 0, 0.4)',
  shadowMd: '0 4px 6px rgba(0, 0, 0, 0.4)',
  shadowLg: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
  shadowAccent: 'none',

  fontSans: "'Plus Jakarta Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontSerif: "'Playfair Display', Georgia, serif",

  skeletonBase: '#18181b',
  skeletonShimmer: '#27272a',
  scrollbarThumb: '#3f3f46',
  scrollbarTrack: '#09090b',
};

export const THEME_ELEGANT: ThemeTokens = {
  id: 'elegant',
  name: 'Modo Claro',
  description: 'Branco puro, limpo e profissional com toque rosa',

  bg: '#F8FAFC',
  bgCard: '#FFFFFF',
  bgInput: '#FFFFFF',
  bgSidebar: '#FFFFFF',
  bgHover: '#F1F5F9',
  bgOverlay: 'rgba(15, 23, 42, 0.4)',
  bgGlass: 'rgba(255, 255, 255, 0.95)',

  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  textInverse: '#FFFFFF',

  accent: '#FF1E8A',
  accentLight: '#FF4DA3',
  accentMuted: 'rgba(255, 30, 138, 0.12)',
  accentGradient: 'linear-gradient(135deg, #FF1E8A, #FF1E8A)',
  accentHover: '#E01177',

  border: '#E2E8F0',
  borderHover: '#CBD5E1',
  borderActive: '#FF1E8A',

  btnPrimaryBg: 'linear-gradient(135deg, #FF1E8A, #FF1E8A)',
  btnPrimaryText: '#FFFFFF',
  btnPrimaryHover: 'none',
  btnOutlineBorder: '#E2E8F0',
  btnOutlineText: '#0F172A',
  btnOutlineHoverBg: '#F1F5F9',

  calendarActiveBg: '#FF1E8A',
  calendarActiveText: '#FFFFFF',
  calendarAvailableBg: 'rgba(255, 30, 138, 0.08)',
  calendarUnavailableBg: '#F8FAFC',

  inputBg: '#FFFFFF',
  inputBorder: '#CBD5E1',
  inputFocusBorder: '#FF1E8A',
  inputPlaceholder: '#94A3B8',
  inputText: '#0F172A',

  cardBg: '#FFFFFF',
  cardBorder: '#E2E8F0',
  cardShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.05)',
  glassBlur: '16px',

  sidebarBg: '#FFFFFF',
  sidebarBorder: '#E2E8F0',
  sidebarHover: '#F1F5F9',
  sidebarActiveItemBg: '#FF1E8A',
  sidebarActiveItemText: '#FFFFFF',

  success: '#16a34a',
  warning: '#d97706',
  error: '#dc2626',
  info: '#2563eb',

  shadowSm: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
  shadowMd: '0 4px 6px -1px rgba(0, 0, 0, 0.07)',
  shadowLg: '0 10px 15px -3px rgba(0, 0, 0, 0.08)',
  shadowAccent: 'none',

  fontSans: "'Plus Jakarta Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontSerif: "'Playfair Display', Georgia, serif",

  skeletonBase: '#F1F5F9',
  skeletonShimmer: '#E2E8F0',
  scrollbarThumb: '#CBD5E1',
  scrollbarTrack: '#F8FAFC',
};

export type FontStyle = 'serif' | 'sans';

export interface CustomPaletteConfig {
  primary?: string;
  background?: string;
  text?: string;
  card?: string;
  fontStyle?: FontStyle;
  btnTextColor?: string; // User override for button text color (e.g. '#FFFFFF' or '#0F172A')
}

// ─── Theme Map ────────────────────────────────────────────────────────────────
export const THEMES: Record<string, ThemeTokens> = {
  classic: THEME_CLASSIC,
  noir: THEME_NOIR,
  elegant: THEME_ELEGANT,
};

// ─── Context ──────────────────────────────────────────────────────────────────
interface ThemeContextType {
  theme: ThemeTokens;
  themeId: string;
  fontStyle: FontStyle;
  setFontStyle: (style: FontStyle) => void;
  setThemeId: (id: string) => void;
  setCustomPalette: (palette: CustomPaletteConfig | undefined) => void;
  themes: typeof THEMES;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// ─── Color Luminance Helper ───────────────────────────────────────────────────
function isLightHexColor(color?: string): boolean {
  if (!color || !color.startsWith('#')) return false;
  let hex = color.slice(1).trim();
  if (hex.length === 3) {
    hex = hex.split('').map((c) => c + c).join('');
  }
  if (hex.length !== 6) return false;
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.52;
}

// ─── Apply CSS Variables ──────────────────────────────────────────────────────
function applyThemeToDOM(tokens: ThemeTokens) {
  const root = document.documentElement;
  const isLight = tokens.id === 'elegant' || isLightHexColor(tokens.bg);

  root.style.setProperty('--theme-bg', tokens.bg);
  root.style.setProperty('--theme-bg-card', tokens.bgCard);
  root.style.setProperty('--theme-bg-input', tokens.bgInput);
  root.style.setProperty('--theme-bg-sidebar', tokens.bgSidebar);
  root.style.setProperty('--theme-bg-hover', tokens.bgHover);
  root.style.setProperty('--theme-bg-overlay', tokens.bgOverlay);
  root.style.setProperty('--theme-bg-glass', tokens.bgGlass);

  root.style.setProperty('--theme-text-primary', tokens.textPrimary);
  root.style.setProperty('--theme-text-secondary', tokens.textSecondary);
  root.style.setProperty('--theme-text-muted', tokens.textMuted);
  root.style.setProperty('--theme-text-inverse', tokens.textInverse);

  root.style.setProperty('--theme-accent', tokens.accent);
  root.style.setProperty('--theme-accent-light', tokens.accentLight);
  root.style.setProperty('--theme-accent-muted', tokens.accentMuted);
  root.style.setProperty('--theme-accent-gradient', tokens.accentGradient);
  root.style.setProperty('--theme-accent-hover', tokens.accentHover);

  root.style.setProperty('--theme-border', tokens.border);
  root.style.setProperty('--theme-border-hover', tokens.borderHover);
  root.style.setProperty('--theme-border-active', tokens.borderActive);

  root.style.setProperty('--theme-btn-primary-bg', tokens.btnPrimaryBg);
  root.style.setProperty('--theme-btn-primary-text', tokens.btnPrimaryText);
  root.style.setProperty('--theme-btn-primary-hover', tokens.btnPrimaryHover);

  root.style.setProperty('--theme-calendar-active-bg', tokens.calendarActiveBg);
  root.style.setProperty('--theme-calendar-active-text', tokens.calendarActiveText);
  root.style.setProperty('--theme-calendar-available-bg', tokens.calendarAvailableBg);

  root.style.setProperty('--theme-input-bg', tokens.inputBg);
  root.style.setProperty('--theme-input-border', tokens.inputBorder);
  root.style.setProperty('--theme-input-focus-border', tokens.inputFocusBorder);
  root.style.setProperty('--theme-input-placeholder', tokens.inputPlaceholder);
  root.style.setProperty('--theme-input-text', tokens.inputText);

  root.style.setProperty('--theme-card-bg', tokens.cardBg);
  root.style.setProperty('--theme-card-border', tokens.cardBorder);
  root.style.setProperty('--theme-card-shadow', tokens.cardShadow);
  root.style.setProperty('--theme-glass-blur', tokens.glassBlur);

  root.style.setProperty('--theme-sidebar-bg', tokens.sidebarBg);
  root.style.setProperty('--theme-sidebar-border', tokens.sidebarBorder);
  root.style.setProperty('--theme-sidebar-hover', tokens.sidebarHover);
  root.style.setProperty('--theme-sidebar-active-bg', tokens.sidebarActiveItemBg);
  root.style.setProperty('--theme-sidebar-active-text', tokens.sidebarActiveItemText);

  root.style.setProperty('--theme-success', tokens.success);
  root.style.setProperty('--theme-warning', tokens.warning);
  root.style.setProperty('--theme-error', tokens.error);
  root.style.setProperty('--theme-info', tokens.info);

  root.style.setProperty('--theme-shadow-sm', tokens.shadowSm);
  root.style.setProperty('--theme-shadow-md', tokens.shadowMd);
  root.style.setProperty('--theme-shadow-lg', tokens.shadowLg);
  root.style.setProperty('--theme-shadow-accent', tokens.shadowAccent);

  root.style.setProperty('--theme-font-sans', tokens.fontSans);
  root.style.setProperty('--theme-font-serif', tokens.fontSerif);

  root.style.setProperty('--theme-skeleton-base', tokens.skeletonBase);
  root.style.setProperty('--theme-skeleton-shimmer', tokens.skeletonShimmer);
  root.style.setProperty('--theme-scrollbar-thumb', tokens.scrollbarThumb);
  root.style.setProperty('--theme-scrollbar-track', tokens.scrollbarTrack);

  // ── Apple iOS 26 / iPhone 17 Liquid Glass Tokens (inspirado em iOS 26 real) ──
  // Light: cristal leitoso luminoso com aro branco especular e refração suave sem ficar cinza.
  // Dark: vidro fumê profundo com leve realce de brilho interno e borda prismática sutil.
  root.style.setProperty(
    '--glass-canvas-bg',
    isLight
      ? `radial-gradient(ellipse 80% 50% at 10% -6%, color-mix(in srgb, ${tokens.accent} 8%, transparent), transparent 60%), radial-gradient(ellipse 65% 45% at 92% 16%, color-mix(in srgb, ${tokens.accent} 5%, transparent), transparent 58%), ${tokens.bg}`
      : `radial-gradient(ellipse 85% 55% at 15% -5%, color-mix(in srgb, ${tokens.accent} 16%, transparent), transparent 62%), radial-gradient(ellipse 65% 48% at 90% 20%, color-mix(in srgb, ${tokens.accent} 10%, transparent), transparent 58%), ${tokens.bg}`
  );
  root.style.setProperty(
    '--glass-surface',
    isLight
      ? `color-mix(in srgb, ${tokens.cardBg} 76%, transparent)`
      : `color-mix(in srgb, ${tokens.cardBg} 66%, transparent)`
  );
  root.style.setProperty(
    '--glass-surface-strong',
    isLight
      ? `color-mix(in srgb, ${tokens.cardBg} 82%, transparent)`
      : `color-mix(in srgb, ${tokens.cardBg} 78%, transparent)`
  );
  root.style.setProperty(
    '--glass-surface-subtle',
    isLight
      ? `color-mix(in srgb, ${tokens.cardBg} 58%, transparent)`
      : `rgba(255, 255, 255, 0.05)`
  );
  root.style.setProperty(
    '--glass-border',
    isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.16)'
  );
  root.style.setProperty(
    '--glass-border-subtle',
    isLight
      ? `color-mix(in srgb, ${tokens.border} 52%, rgba(15, 23, 42, 0.06))`
      : 'rgba(255, 255, 255, 0.11)'
  );
  root.style.setProperty(
    '--glass-specular',
    isLight
      ? 'inset 0 0 0 1px rgba(255, 255, 255, 0.85), inset 0 1.5px 1px rgba(255, 255, 255, 1), inset 0 -1px 1px rgba(255, 255, 255, 0.55)'
      : 'inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.22), inset 0 -1px 0 rgba(0, 0, 0, 0.30)'
  );
  root.style.setProperty(
    '--glass-shadow',
    isLight
      ? '0 10px 30px -10px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.035)'
      : '0 18px 44px -14px rgba(0, 0, 0, 0.55), 0 2px 10px -2px rgba(0, 0, 0, 0.35)'
  );
  root.style.setProperty(
    '--glass-shadow-float',
    isLight
      ? '0 20px 50px -12px rgba(15, 23, 42, 0.14), 0 4px 16px -4px rgba(15, 23, 42, 0.05)'
      : '0 28px 64px -16px rgba(0, 0, 0, 0.72), 0 4px 18px -4px rgba(0, 0, 0, 0.45)'
  );
  root.style.setProperty(
    '--glass-backdrop',
    isLight
      ? 'saturate(185%) blur(24px) brightness(1.05)'
      : 'saturate(200%) blur(26px) brightness(1.08)'
  );
  root.style.setProperty(
    '--glass-backdrop-strong',
    isLight
      ? 'saturate(195%) blur(30px) brightness(1.06)'
      : 'saturate(210%) blur(32px) brightness(1.10)'
  );
  root.style.setProperty(
    '--glass-input-bg',
    isLight ? `color-mix(in srgb, ${tokens.inputBg} 76%, transparent)` : 'rgba(255, 255, 255, 0.06)'
  );
  root.style.setProperty(
    '--glass-pill-bg',
    isLight ? `color-mix(in srgb, ${tokens.cardBg} 78%, transparent)` : 'rgba(255, 255, 255, 0.09)'
  );
  // Botões circulares em Liquid Glass realista (como o "X" e controles de navegação do iOS 26)
  // Corpo límpido "de água": transparência cristalina com brilho especular nas bordas e sombra flutuante
  root.style.setProperty(
    '--glass-close-bg',
    isLight
      ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.48) 0%, rgba(255, 255, 255, 0.16) 52%, rgba(255, 255, 255, 0.34) 100%)'
      : 'linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.05) 54%, rgba(255, 255, 255, 0.12) 100%)'
  );
  root.style.setProperty(
    '--glass-close-bg-pressed',
    isLight
      ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.08) 54%, rgba(255, 255, 255, 0.24) 100%)'
      : 'linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0.08) 54%, rgba(255, 255, 255, 0.18) 100%)'
  );
  root.style.setProperty(
    '--glass-close-border',
    isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.28)'
  );
  root.style.setProperty(
    '--glass-close-shadow',
    isLight
      ? 'inset 0 1.5px 1px rgba(255, 255, 255, 0.98), inset 0 -1.5px 1.5px rgba(255, 255, 255, 0.72), inset 1.5px 0 1.5px rgba(255, 255, 255, 0.65), inset -1.5px 0 1.5px rgba(255, 255, 255, 0.65), 0 8px 22px -6px rgba(15, 23, 42, 0.20), 0 1.5px 3px rgba(15, 23, 42, 0.07)'
      : 'inset 0 1.5px 1px rgba(255, 255, 255, 0.56), inset 0 -1px 1.5px rgba(255, 255, 255, 0.16), inset 1px 0 1px rgba(255, 255, 255, 0.2), inset -1px 0 1px rgba(255, 255, 255, 0.2), 0 8px 22px -6px rgba(0, 0, 0, 0.62), 0 2px 6px rgba(0, 0, 0, 0.3)'
  );
  root.style.setProperty(
    '--glass-close-shadow-pressed',
    isLight
      ? 'inset 0 1.5px 1.5px rgba(255, 255, 255, 1), inset 0 -1.5px 2px rgba(255, 255, 255, 0.85), inset 0 0 12px rgba(255, 255, 255, 0.55), 0 16px 34px -8px rgba(15, 23, 42, 0.26), 0 2px 6px rgba(15, 23, 42, 0.08)'
      : 'inset 0 1.5px 1.2px rgba(255, 255, 255, 0.75), inset 0 -1.5px 2px rgba(255, 255, 255, 0.24), inset 0 0 14px rgba(255, 255, 255, 0.14), 0 16px 34px -8px rgba(0, 0, 0, 0.65), 0 3px 8px rgba(0, 0, 0, 0.3)'
  );
  root.style.setProperty('--glass-close-spec', isLight ? '0.88' : '0.48');
  root.style.setProperty(
    '--glass-overlay-scrim',
    isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(0, 0, 0, 0.54)'
  );
  root.style.setProperty('--glass-blur', '24px');
  root.style.setProperty('--glass-blur-strong', '30px');

  // Also update body background directly for immediate visual feedback
  document.body.style.background = tokens.bg;
  document.body.style.color = tokens.textPrimary;
}

// ─── Helper for Dynamic Gradients ─────────────────────────────────────────────
export function adjustColorBrightness(hexColor: string, percent: number): string {
  const cleanHex = hexColor.replace('#', '');
  if (cleanHex.length !== 6) return hexColor;
  let r = parseInt(cleanHex.substring(0, 2), 16) || 0;
  let g = parseInt(cleanHex.substring(2, 4), 16) || 0;
  let b = parseInt(cleanHex.substring(4, 6), 16) || 0;

  r = Math.min(255, Math.max(0, Math.round(r + (255 - r) * (percent / 100))));
  g = Math.min(255, Math.max(0, Math.round(g + (255 - g) * (percent / 100))));
  b = Math.min(255, Math.max(0, Math.round(b + (255 - b) * (percent / 100))));

  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ─── Provider ─────────────────────────────────────────────────────────────────
export const ThemeProvider: React.FC<{
  children: React.ReactNode;
  initialThemeId?: string;
  initialCustomPalette?: CustomPaletteConfig;
}> = ({
  children,
  initialThemeId = 'elegant',
  initialCustomPalette = { primary: DEFAULT_ACCENT, fontStyle: 'sans', btnTextColor: '#FFFFFF' },
}) => {
  const [themeId, setThemeId] = useState(initialThemeId);
  const [customPalette, setCustomPalette] = useState<CustomPaletteConfig | undefined>(initialCustomPalette);
  const [fontStyle, setFontStyle] = useState<FontStyle>(
    initialCustomPalette?.fontStyle || 'sans'
  );

  const theme = useMemo(() => {
    const baseTheme = THEMES[themeId] || THEME_ELEGANT;
    const isLightMode = themeId === 'elegant' || baseTheme.id === 'elegant';

    // Apply font override
    const activeFontStyle = customPalette?.fontStyle || fontStyle;
    const resolvedFontSerif = activeFontStyle === 'sans'
      ? "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif"
      : "'Playfair Display', Georgia, serif";

    const primary = normalizeAccentColor(customPalette?.primary);

    let btnTextColor = baseTheme.btnPrimaryText;
    if (primary) {
      // If user explicitly set button text color, respect it
      if (customPalette?.btnTextColor) {
        btnTextColor = customPalette.btnTextColor;
      } else {
        // Auto-calculate luminance for high contrast
        const hex = primary.replace('#', '');
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        const rVal = isNaN(r) ? 201 : r;
        const gVal = isNaN(g) ? 150 : g;
        const bVal = isNaN(b) ? 59 : b;
        const lum = 0.2126 * rVal + 0.7152 * gVal + 0.0722 * bVal;
        btnTextColor = lum > 145 ? '#000000' : '#FFFFFF';
      }
    }

    return {
      ...baseTheme,
      fontSerif: resolvedFontSerif,
      ...(isLightMode && {
        shadowAccent: 'none',
        btnPrimaryHover: 'none',
        cardShadow: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 10px 28px -12px rgba(15,23,42,0.08)',
        shadowSm: '0 2px 8px -2px rgba(15,23,42,0.05)',
        shadowMd: '0 10px 26px -10px rgba(15,23,42,0.08)',
        shadowLg: '0 20px 44px -14px rgba(15,23,42,0.12)',
      }),
      ...(customPalette?.background && { bg: customPalette.background }),
      ...(customPalette?.card && {
        cardBg: customPalette.card,
        bgCard: customPalette.card,
      }),
      ...(customPalette?.text && { textPrimary: customPalette.text }),
      ...(primary && {
        accent: primary,
        accentLight: adjustColorBrightness(primary, 15),
        accentHover: adjustColorBrightness(primary, 8),
        accentMuted: `${primary}25`,
        accentGradient: `linear-gradient(135deg, ${primary}, ${primary})`,
        btnPrimaryBg: `linear-gradient(135deg, ${primary}, ${primary})`,
        btnPrimaryText: btnTextColor,
        btnPrimaryHover: 'none',
        borderActive: primary,
        inputFocusBorder: primary,
        calendarActiveBg: primary,
        calendarActiveText: btnTextColor,
        calendarAvailableBg: `${primary}18`,
        sidebarActiveItemBg: primary,
        sidebarActiveItemText: btnTextColor,
        shadowAccent: 'none',
      }),
    };
  }, [themeId, customPalette, fontStyle]);

  useEffect(() => {
    applyThemeToDOM(theme);
  }, [theme]);

  const value = useMemo(
    () => ({
      theme,
      themeId,
      fontStyle,
      setFontStyle: (s: FontStyle) => {
        setFontStyle(s);
        setCustomPalette(prev => ({ ...prev, fontStyle: s }));
      },
      setThemeId,
      setCustomPalette,
      themes: THEMES,
    }),
    [theme, themeId, fontStyle]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

// ─── Utility: Get theme by ID (for public pages that load theme from DB) ─────
export function getThemeById(id: string): ThemeTokens {
  return THEMES[id] || THEME_ELEGANT;
}

