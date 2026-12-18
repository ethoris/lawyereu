// Kolory jasny/ciemny. Tekst podstawowy i pomocniczy mają kontrast ≥ 7:1 / ≥ 4.5:1 do tła (WCAG AA/AAA).

import { useColorScheme } from 'react-native';

export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  success: string;
  successBg: string;
  danger: string;
  dangerBg: string;
  warning: string;
  noticeBg: string;
  noticeBorder: string;
  noticeText: string;
  stepTodo: string;
}

const light: Palette = {
  background: '#FFFFFF',
  surface: '#F4F5F7',
  surfaceAlt: '#E8EAEE',
  border: '#C9CDD4',
  text: '#111827',
  textMuted: '#4B5563',
  primary: '#1D4ED8',
  onPrimary: '#FFFFFF',
  success: '#166534',
  successBg: '#DCFCE7',
  danger: '#B91C1C',
  dangerBg: '#FEE2E2',
  warning: '#92400E',
  noticeBg: '#FFF7E0',
  noticeBorder: '#E7C873',
  noticeText: '#5C3B06',
  stepTodo: '#D5D9E0',
};

const dark: Palette = {
  background: '#0D1117',
  surface: '#161B22',
  surfaceAlt: '#21262D',
  border: '#3A424D',
  text: '#F0F3F6',
  textMuted: '#B8C0CA',
  primary: '#8AB4FF',
  onPrimary: '#0D1117',
  success: '#7EE2A0',
  successBg: '#12301F',
  danger: '#FF9C9C',
  dangerBg: '#3A1515',
  warning: '#F5C36B',
  noticeBg: '#2B2110',
  noticeBorder: '#6B5321',
  noticeText: '#F7DFA4',
  stepTodo: '#39414C',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const radius = { sm: 6, md: 10, lg: 14 } as const;

/** Minimalny obszar dotyku (wytyczne Android/iOS). */
export const MIN_TOUCH = 44;

export function useTheme(): { colors: Palette; scheme: 'light' | 'dark' } {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { colors: scheme === 'dark' ? dark : light, scheme };
}

export const palettes = { light, dark };
