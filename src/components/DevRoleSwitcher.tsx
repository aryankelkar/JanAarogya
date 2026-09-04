/**
 * Role switcher helper for development & Phase 0/1 testing.
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../core/sessionStore';
import { UserRole } from '../types/domain';
import { colors, spacing, typography, layout } from '../core/theme';
import { voiceService } from '../services/voiceService';

export const DevRoleSwitcher: React.FC = () => {
  if (!__DEV__) {
    return null;
  }

  const { t } = useTranslation();
  const currentRole = useSessionStore((state) => state.currentRole);
  const setRole = useSessionStore((state) => state.setRole);

  const roles: UserRole[] = ['asha', 'patient', 'doctor', 'chemist', 'admin'];

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('common.switchRole')}</Text>
      <View style={styles.buttonRow}>
        {roles.map((role) => {
          const isActive = currentRole === role;
          return (
            <TouchableOpacity
              key={role}
              style={[
                styles.roleButton,
                isActive && styles.roleButtonActive,
              ]}
              onPress={() => {
                voiceService.stop();
                setRole(role);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Switch role to ${role}`}
              accessibilityState={{ selected: isActive }}
            >
              <Text
                style={[
                  styles.roleText,
                  isActive && styles.roleTextActive,
                ]}
              >
                {t(`roles.${role}`)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    marginVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  title: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  roleButton: {
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  roleButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  roleText: {
    ...typography.label,
    fontSize: 14,
    color: colors.textPrimary,
  },
  roleTextActive: {
    color: colors.textOnPrimary,
  },
});
