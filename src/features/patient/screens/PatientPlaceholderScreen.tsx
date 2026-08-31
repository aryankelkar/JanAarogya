/**
 * Placeholder screen for Patient Care Journey flow.
 * Aligned with Architecture.md §2 and Design.md §8.
 */

import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { SyncStatusBar } from '../../../components/SyncStatusBar';
import { DevRoleSwitcher } from '../../../components/DevRoleSwitcher';
import { AppButton } from '../../../components/AppButton';
import { useAuth } from '../../auth/hooks/useAuth';

export const PatientPlaceholderScreen: React.FC = () => {
  const { t } = useTranslation();
  const { logout } = useAuth();

  return (
    <View style={styles.container}>
      <SyncStatusBar />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.badge}>{t('roles.patient')}</Text>
          <Text style={styles.title}>{t('navigation.careJourney')}</Text>
          <Text style={styles.subtitle}>{t('placeholders.patientWelcome')}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Upcoming Visits & Timeline</Text>
          <Text style={styles.cardBody}>
            Offline-first medical history, active prescriptions, and referral status tracking will appear here.
          </Text>
        </View>

        <DevRoleSwitcher />

        <AppButton
          title={t('auth.logout')}
          variant="outline"
          onPress={logout}
          style={styles.logoutButton}
        />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
  },
  header: {
    marginBottom: spacing.xl,
  },
  badge: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.primaryDark,
    backgroundColor: colors.primaryLight,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.titleLarge,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.lg,
  },
  cardTitle: {
    ...typography.titleMedium,
    marginBottom: spacing.sm,
  },
  cardBody: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
  },
  logoutButton: {
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
});
