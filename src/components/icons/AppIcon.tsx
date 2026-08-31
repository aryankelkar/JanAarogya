/**
 * Semantic Vector Icon Component for Jan-Aarogya.
 * Replaces all emojis and Unicode symbols with a consistent professional vector icon system.
 * Built with @expo/vector-icons (Ionicons).
 * Aligned with Design.md §4, UI/UX Master Plan, and Accessibility Standards.
 */

import React from 'react';
import { StyleProp, TextStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../../core/theme';

export type AppIconName =
  // Bottom Navigation Icons
  | 'nav-patients'
  | 'nav-register'
  | 'nav-gaps'
  | 'nav-queue'
  | 'nav-referrals'
  | 'nav-care'
  | 'nav-reminders'
  | 'nav-profile'
  // Common Actions
  | 'search'
  | 'back'
  | 'close'
  | 'add'
  | 'edit'
  | 'delete'
  | 'filter'
  | 'refresh'
  | 'chevron-forward'
  | 'chevron-back'
  | 'chevron-down'
  | 'chevron-up'
  | 'arrow-forward'
  // Clinical & Domain Icons
  | 'vitals'
  | 'heart'
  | 'pulse'
  | 'blood-pressure'
  | 'oxygen'
  | 'temperature'
  | 'glucose'
  | 'prescription'
  | 'document'
  | 'medication'
  | 'referral'
  | 'calendar'
  | 'triage'
  | 'hospital'
  // Status & Connectivity
  | 'sync'
  | 'synced'
  | 'offline'
  | 'online'
  | 'check'
  | 'warning'
  | 'danger'
  | 'info'
  | 'conflict'
  | 'time'
  // Accessibility & Multilingual
  | 'voice'
  | 'voice-playing'
  | 'language'
  | 'settings'
  | 'phone'
  | 'call'
  | 'mail'
  | 'home'
  | 'location'
  | 'user'
  | 'users'
  | 'lock'
  | 'logout'
  | 'eye'
  | 'eye-off'
  | 'help'
  | 'shield'
  | 'security'
  | 'medical'
  // Teleconsultation & Media
  | 'video'
  | 'camera'
  | 'camera-off'
  | 'mic'
  | 'mic-off'
  | 'volume-2'
  | 'volume-x'
  | 'phone-off';

export type AppIconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

interface AppIconProps {
  name: AppIconName;
  size?: AppIconSize;
  color?: string;
  focused?: boolean;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

const SIZE_MAP: Record<string, number> = {
  xs: 14,
  sm: 18,
  md: 22,
  lg: 26,
  xl: 32,
};

// Map semantic Jan-Aarogya names to Ionicons glyphs (outline when inactive, filled when focused)
function getIoniconName(name: AppIconName, focused: boolean): keyof typeof Ionicons.glyphMap {
  switch (name) {
    // Navigation
    case 'nav-patients':
      return focused ? 'people' : 'people-outline';
    case 'nav-register':
      return focused ? 'person-add' : 'person-add-outline';
    case 'nav-gaps':
      return focused ? 'alert-circle' : 'alert-circle-outline';
    case 'nav-queue':
      return focused ? 'list' : 'list-outline';
    case 'nav-referrals':
      return focused ? 'swap-horizontal' : 'swap-horizontal-outline';
    case 'nav-care':
      return focused ? 'heart-half' : 'heart-outline';
    case 'nav-reminders':
      return focused ? 'calendar' : 'calendar-outline';
    case 'nav-profile':
      return focused ? 'person-circle' : 'person-circle-outline';

    // Actions
    case 'search':
      return 'search-outline';
    case 'back':
      return 'arrow-back-outline';
    case 'close':
      return 'close-outline';
    case 'add':
      return 'add-outline';
    case 'edit':
      return 'create-outline';
    case 'delete':
      return 'trash-outline';
    case 'filter':
      return 'funnel-outline';
    case 'refresh':
      return 'refresh-outline';
    case 'chevron-forward':
      return 'chevron-forward';
    case 'chevron-back':
      return 'chevron-back';
    case 'chevron-down':
      return 'chevron-down';
    case 'chevron-up':
      return 'chevron-up';
    case 'arrow-forward':
      return 'arrow-forward-outline';

    // Clinical & Domain
    case 'vitals':
    case 'pulse':
      return 'pulse-outline';
    case 'heart':
      return 'heart';
    case 'blood-pressure':
      return 'speedometer-outline';
    case 'oxygen':
      return 'water-outline';
    case 'temperature':
      return 'thermometer-outline';
    case 'glucose':
      return 'flask-outline';
    case 'prescription':
    case 'medication':
      return 'medkit-outline';
    case 'document':
      return 'document-text-outline';
    case 'referral':
      return 'swap-horizontal-outline';
    case 'calendar':
      return 'calendar-outline';
    case 'triage':
      return 'shield-checkmark-outline';
    case 'hospital':
      return 'business-outline';

    // Status & Connectivity
    case 'sync':
      return 'sync-outline';
    case 'synced':
      return 'checkmark-circle-outline';
    case 'offline':
      return 'cloud-offline-outline';
    case 'online':
      return 'cloud-done-outline';
    case 'check':
      return 'checkmark-circle';
    case 'warning':
      return 'warning-outline';
    case 'danger':
      return 'alert-circle';
    case 'info':
      return 'information-circle-outline';
    case 'conflict':
      return 'git-compare-outline';
    case 'time':
      return 'time-outline';

    // Accessibility & Multilingual & Auth
    case 'voice':
      return 'volume-high-outline';
    case 'voice-playing':
      return 'volume-high';
    case 'language':
      return 'globe-outline';
    case 'settings':
      return 'settings-outline';
    case 'phone':
      return 'call-outline';
    case 'location':
      return 'location-outline';
    case 'user':
      return 'person-outline';
    case 'users':
      return 'people-outline';
    case 'lock':
      return focused ? 'lock-closed' : 'lock-closed-outline';
    case 'logout':
      return focused ? 'log-out' : 'log-out-outline';
    case 'eye':
      return 'eye-outline';
    case 'eye-off':
      return 'eye-off-outline';
    case 'help':
      return 'help-circle-outline';
    case 'shield':
    case 'security':
      return 'shield-checkmark-outline';
    case 'medical':
      return 'medkit-outline';

    // Teleconsultation & Media
    case 'video':
      return 'videocam-outline';
    case 'camera':
      return 'camera-outline';
    case 'camera-off':
      return 'videocam-off-outline';
    case 'mic':
      return 'mic-outline';
    case 'mic-off':
      return 'mic-off-outline';
    case 'volume-2':
      return 'volume-high-outline';
    case 'volume-x':
      return 'volume-mute-outline';
    case 'phone-off':
      return 'call-outline';

    default:
      return 'ellipse-outline';
  }
}

export const AppIcon: React.FC<AppIconProps> = ({
  name,
  size = 'md',
  color = colors.textPrimary,
  focused = false,
  style,
  accessibilityLabel,
}) => {
  const pixelSize = typeof size === 'number' ? size : SIZE_MAP[size] || 22;
  const iconGlyph = getIoniconName(name, focused);

  return (
    <Ionicons
      name={iconGlyph}
      size={pixelSize}
      color={color}
      style={style}
      accessibilityLabel={accessibilityLabel}
    />
  );
};
