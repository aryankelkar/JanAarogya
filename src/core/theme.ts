/**
 * Jan-Aarogya Production Design System Tokens.
 * Optimized for mobile healthcare, outdoor sunlight legibility, and high-contrast accessibility.
 * Aligned with Design.md §2, §3, §4, PRD.md §13, and UI/UX Master Plan.
 */

export const colors = {
  // Brand & Clinical Primary
  primary: '#0F766E', // Teal 700 - Authority, calm clinical focus
  primaryLight: '#CCFBF1', // Teal 100 - Active chips, subtle tint
  primarySubtle: '#F0FDFA', // Teal 50 - Light container fills
  primaryBorder: '#99F6E4', // Teal 200 - Clean primary boundary
  primaryDark: '#115E59', // Teal 800 - Pressed states, active borders
  primaryText: '#042F2E', // Teal 950 - High contrast text on teal tint

  // Semantic Status Colors (Verified high-contrast combinations)
  success: '#15803D', // Green 700 - Completed / Synced / Low Risk
  successBg: '#F0FDF4', // Green 50 - Subtle background
  successBorder: '#BBF7D0', // Green 200 - Clean border
  successText: '#14532D', // Green 900

  warning: '#B45309', // Amber 700 - Pending / Syncing / Moderate Risk
  warningBg: '#FFFBEB', // Amber 50
  warningBorder: '#FDE68A', // Amber 200
  warningText: '#78350F', // Amber 900

  danger: '#B91C1C', // Red 700 - Urgent / Error / High Risk / Emergency
  dangerBg: '#FEF2F2', // Red 50
  dangerBorder: '#FECACA', // Red 200
  dangerText: '#7F1D1D', // Red 900

  info: '#1D4ED8', // Blue 700 - Informational / In Progress / Referral
  infoBg: '#EFF6FF', // Blue 50
  infoBorder: '#BFDBFE', // Blue 200
  infoText: '#1E3A8A', // Blue 900

  // Neutral Background & Surface
  background: '#F8FAFC', // Slate 50 - Soft ambient base
  surface: '#FFFFFF', // Pure clean surface
  surfaceSubtle: '#F1F5F9', // Slate 100 - Nested sections & inactive chips
  surfaceMuted: '#E2E8F0', // Slate 200 - Disabled / subtle divider

  // Border & Dividers
  border: '#CBD5E1', // Slate 300 - Standard input & card border
  borderLight: '#E2E8F0', // Slate 200 - Clean lightweight separators
  borderSubtle: '#E2E8F0', // Slate 200 - Clean lightweight separators
  borderFocus: '#0F766E', // Teal 700 - Focused input outline

  // Semantic Aliases
  error: '#B91C1C',
  errorLight: '#FEF2F2',
  successLight: '#F0FDF4',
  surfaceHighlight: '#F8FAFC',
  shadow: '#0F172A',

  // High-Contrast Outdoor Legible Typography
  textPrimary: '#0F172A', // Slate 900 - 100% readable in sunlight
  textSecondary: '#334155', // Slate 700 - Key metadata & clinical labels
  textMuted: '#64748B', // Slate 500 - Timestamps & secondary captions
  textDisabled: '#94A3B8', // Slate 400 - Inactive placeholder
  textOnPrimary: '#FFFFFF', // Pure white on dark primary
};

export const roleColors = {
  patient: {
    primary: '#0F766E',
    light: '#CCFBF1',
    subtle: '#F0FDFA',
    text: '#042F2E',
    border: '#CCFBF1',
  },
  asha: {
    primary: '#D97706',
    light: '#FDE68A',
    subtle: '#FFFBEB',
    text: '#78350F',
    border: '#FDE68A',
  },
  doctor: {
    primary: '#2563EB',
    light: '#BFDBFE',
    subtle: '#EFF6FF',
    text: '#1E3A8A',
    border: '#BFDBFE',
  },
  admin: {
    primary: '#334155',
    light: '#E2E8F0',
    subtle: '#F1F5F9',
    text: '#0F172A',
    border: '#CBD5E1',
  },
  chemist: {
    primary: '#059669', // Emerald 600
    light: '#A7F3D0', // Emerald 200
    subtle: '#ECFDF5', // Emerald 50
    text: '#064E3B', // Emerald 900
    border: '#A7F3D0',
  },
};

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const typography = {
  pageTitle: {
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 34,
    color: colors.textPrimary,
  },
  displayHeader: {
    fontSize: 24,
    fontWeight: '700' as const,
    lineHeight: 30,
    color: colors.textPrimary,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600' as const,
    lineHeight: 26,
    color: colors.textPrimary,
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  bodyLarge: {
    fontSize: 16,
    fontWeight: '400' as const,
    lineHeight: 24,
    color: colors.textPrimary,
  },
  body: {
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  bodyMedium: {
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  bodySecondary: {
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  captionBold: {
    fontSize: 12,
    fontWeight: '700' as const,
    lineHeight: 16,
    color: colors.textPrimary,
  },
  caption: {
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  label: {
    fontSize: 14,
    fontWeight: '600' as const,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  appTitle: {
    fontSize: 30,
    fontWeight: '700' as const,
    lineHeight: 36,
    color: colors.textPrimary,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textOnPrimary,
  },
  // Aliases
  titleLarge: {
    fontSize: 22,
    fontWeight: '700' as const,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  titleMedium: {
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colors.textPrimary,
  },
  sectionHeading: {
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colors.textPrimary,
  },
  captionMedium: {
    fontSize: 12,
    fontWeight: '500' as const,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  bodyBold: {
    fontSize: 14,
    fontWeight: '700' as const,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  bodySmall: {
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  h1: {
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 34,
    color: colors.textPrimary,
  },
  h2: {
    fontSize: 22,
    fontWeight: '700' as const,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  h3: {
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colors.textPrimary,
  },
  h4: {
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colors.textPrimary,
  },
};

import { Platform } from 'react-native';

export const layout = {
  minTouchTarget: 48, // Standard 48dp interactive bounding box
  inputHeight: 52,
  borderRadiusSm: 8,
  borderRadiusMd: 12,
  borderRadiusLg: 16,
  borderRadiusPill: 999,
  borderRadius: {
    sm: 8,
    md: 12,
    lg: 16,
    full: 999,
    pill: 999,
  },
  cardShadow: Platform.select({
    web: {
      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.03)',
    },
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 1,
    },
  }) as any,
  shadowSm: Platform.select({
    web: {
      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.03)',
    },
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 1,
    },
  }) as any,
  cardShadowHover: Platform.select({
    web: {
      boxShadow: '0 4px 6px -1px rgba(15, 23, 42, 0.08), 0 2px 4px -2px rgba(15, 23, 42, 0.05)',
    },
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.08,
      shadowRadius: 6,
      elevation: 3,
    },
  }) as any,
};

