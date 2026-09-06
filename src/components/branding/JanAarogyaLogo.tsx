/**
 * Jan-Aarogya Authoritative Production Brand Logo Component.
 * Renders the authoritative brand identity asset with strict 1:1 aspect ratio,
 * contain resizing, and screen-reader accessibility.
 * Bundled statically from local assets with zero runtime network dependencies.
 */

import React from 'react';
import {
  Image,
  StyleSheet,
  ImageStyle,
  StyleProp,
} from 'react-native';
import { useTranslation } from 'react-i18next';

export type JanAarogyaLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export interface JanAarogyaLogoProps {
  /**
   * Predefined standard size token or explicit pixel/dp dimension.
   * - 'xs': 24dp (compact navigation / badges)
   * - 'sm': 32dp (top bars / headers)
   * - 'md': 48dp (cards / modal headers)
   * - 'lg': 80dp (auth entry / hero sections)
   * - 'xl': 104dp (welcome screens)
   * Default: 'md' (48dp)
   */
  size?: JanAarogyaLogoSize;

  /**
   * Custom style overrides. Note: aspectRatio: 1 is strictly preserved.
   */
  style?: StyleProp<ImageStyle>;

  /**
   * Whether the logo is purely decorative (omits screen-reader announcements).
   * Default: false
   */
  decorative?: boolean;

  /**
   * Custom accessibility label override.
   * Default: localized appName or 'Jan-Aarogya'
   */
  accessibilityLabel?: string;
}

const SIZE_MAP: Record<Exclude<JanAarogyaLogoSize, number>, number> = {
  xs: 24,
  sm: 32,
  md: 48,
  lg: 80,
  xl: 104,
};

// Authoritative local bundled in-app logo asset
const LOGO_SOURCE = require('../../../assets/branding/jan-aarogya-logo.png');

export const JanAarogyaLogo: React.FC<JanAarogyaLogoProps> = React.memo(
  ({
    size = 'md',
    style,
    decorative = false,
    accessibilityLabel,
  }) => {
    const { t } = useTranslation();

    const dimension = typeof size === 'number' ? size : (SIZE_MAP[size] ?? 48);
    const resolvedLabel =
      accessibilityLabel ?? t('appName', { defaultValue: 'Jan-Aarogya' });

    return (
      <Image
        source={LOGO_SOURCE}
        style={[
          styles.logo,
          {
            width: dimension,
            height: dimension,
          },
          style,
        ]}
        resizeMode="contain"
        accessible={!decorative}
        accessibilityRole={decorative ? undefined : 'image'}
        accessibilityLabel={decorative ? undefined : resolvedLabel}
      />
    );
  }
);

JanAarogyaLogo.displayName = 'JanAarogyaLogo';

const styles = StyleSheet.create({
  logo: {
    aspectRatio: 1,
  },
});
