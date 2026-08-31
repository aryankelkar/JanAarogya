/**
 * Responsive layout and breakpoint utilities for Jan-Aarogya.
 * Supports Mobile (360-430px), Tablet (600-1023px), Desktop (1024-1439px), and Large Desktop (1440px+).
 * Aligned with UI/UX Master Plan and Web/Laptop Responsive Specifications.
 */

import { useWindowDimensions } from 'react-native';
import { spacing } from './theme';

export const BREAKPOINTS = {
  mobile: 0,
  tablet: 600,
  desktop: 1024,
  largeDesktop: 1440,
} as const;

export const MAX_CONTENT_WIDTH = 1200;
export const MAX_MODAL_WIDTH = 580;
export const MAX_AUTH_WIDTH = 480;
export const MAX_FORM_WIDTH = 720;

export interface ResponsiveInfo {
  width: number;
  height: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isLargeDesktop: boolean;
  isSmallScreen: boolean; // mobile or tablet
  contentPadding: number;
  maxContentWidth: number;
}

export function getResponsiveInfo(width: number, height: number): ResponsiveInfo {
  const isMobile = width < BREAKPOINTS.tablet;
  const isTablet = width >= BREAKPOINTS.tablet && width < BREAKPOINTS.desktop;
  const isDesktop = width >= BREAKPOINTS.desktop && width < BREAKPOINTS.largeDesktop;
  const isLargeDesktop = width >= BREAKPOINTS.largeDesktop;
  const isSmallScreen = isMobile || isTablet;

  const contentPadding = isMobile
    ? spacing.md // 16px
    : isTablet
    ? spacing.lg // 24px
    : isLargeDesktop
    ? spacing.xxl // 40px
    : spacing.xl; // 32px

  return {
    width,
    height,
    isMobile,
    isTablet,
    isDesktop,
    isLargeDesktop,
    isSmallScreen,
    contentPadding,
    maxContentWidth: MAX_CONTENT_WIDTH,
  };
}

/**
 * Hook providing live responsive dimensions and boolean breakpoint flags.
 */
export function useResponsive(): ResponsiveInfo {
  const { width, height } = useWindowDimensions();
  return getResponsiveInfo(width, height);
}
