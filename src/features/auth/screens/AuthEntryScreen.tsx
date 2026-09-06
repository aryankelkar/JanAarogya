/**
 * Production-Grade Authentication Entry & Role Selection Screen.
 * Provides clean, accessible 3-role selection (Patient, ASHA Worker, Doctor)
 * plus discreet protected administrative access for governance.
 * Aligned with UI/UX Master Plan and Role Selection Standards.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { JanAarogyaLogo } from '../../../components/branding';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { MAX_AUTH_WIDTH } from '../../../core/responsive';
import { LanguageCode } from '../../../types/domain';

interface AuthEntryScreenProps {
  onSelectPatient: () => void;
  onSelectAsha: () => void;
  onSelectDoctor: () => void;
  onSelectChemist: () => void;
  onSelectAdmin: () => void;
}

export const AuthEntryScreen: React.FC<AuthEntryScreenProps> = ({
  onSelectPatient,
  onSelectAsha,
  onSelectDoctor,
  onSelectChemist,
  onSelectAdmin,
}) => {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const setLanguage = useSessionStore((state) => state.setLanguage);
  const currentLang = i18n.language as LanguageCode;

  const [isHelpVisible, setIsHelpVisible] = useState(false);

  const handleLanguageChange = (lang: LanguageCode) => {
    i18n.changeLanguage(lang);
    setLanguage(lang);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.md }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.cardContainer}>
          {/* Top Header Row: Brand Logo & Language Switcher */}
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <JanAarogyaLogo size={24} decorative />
              <Text style={styles.brandName}>{t('appName')}</Text>
            </View>

            {/* Compact 3-Way Language Pill */}
            <View style={styles.languagePill} accessibilityRole="toolbar" accessibilityLabel="Select language">
              {(['en', 'hi', 'mr'] as LanguageCode[]).map((lang) => {
                const isActive = currentLang === lang;
                const labelMap: Record<LanguageCode, string> = {
                  en: 'EN',
                  hi: 'हिंदी',
                  mr: 'मराठी',
                };
                return (
                  <TouchableOpacity
                    key={lang}
                    style={[styles.langOption, isActive && styles.langOptionActive]}
                    onPress={() => handleLanguageChange(lang)}
                    accessibilityRole="button"
                    accessibilityLabel={`Switch to ${labelMap[lang]}`}
                    accessibilityState={{ selected: isActive }}
                  >
                    <Text style={[styles.langText, isActive && styles.langTextActive]}>
                      {labelMap[lang]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Hero Heading */}
          <View style={styles.heroSection}>
            <JanAarogyaLogo size={68} style={styles.heroLogo} />
            <Text style={styles.heroTitle}>
              {t('auth.selectRolePrompt', { defaultValue: 'How will you use Jan-Aarogya?' })}
            </Text>
            <Text style={styles.heroSubtitle}>
              {t('auth.selectRoleSub', { defaultValue: 'Select your role to access your healthcare portal' })}
            </Text>
          </View>

          {/* 3 Primary Role Selection Cards */}
          <View style={styles.cardsContainer}>
            {/* 1. Patient Card */}
            <TouchableOpacity
              style={styles.roleCard}
              onPress={onSelectPatient}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t('auth.patientCardTitle')}. ${t('auth.patientCardSubtitle')}`}
            >
              <View style={[styles.cardIconBox, { backgroundColor: roleColors.patient.subtle, borderColor: roleColors.patient.border }]}>
                <AppIcon name="user" size="md" color={roleColors.patient.primary} />
              </View>
              <View style={styles.cardTextContent}>
                <Text style={styles.cardTitle}>{t('auth.patientCardTitle', { defaultValue: 'Patient / नागरिक' })}</Text>
                <Text style={styles.cardSubtitle}>
                  {t('auth.patientCardSubtitle', { defaultValue: 'View prescriptions & health records' })}
                </Text>
              </View>
              <AppIcon name="chevron-forward" size="sm" color={colors.textMuted} />
            </TouchableOpacity>

            {/* 2. ASHA Worker Card */}
            <TouchableOpacity
              style={styles.roleCard}
              onPress={onSelectAsha}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t('auth.ashaCardTitle')}. ${t('auth.ashaCardSubtitle')}`}
            >
              <View style={[styles.cardIconBox, { backgroundColor: roleColors.asha.subtle, borderColor: roleColors.asha.border }]}>
                <AppIcon name="users" size="md" color={roleColors.asha.primary} />
              </View>
              <View style={styles.cardTextContent}>
                <Text style={styles.cardTitle}>{t('auth.ashaCardTitle', { defaultValue: 'ASHA Worker / आशा' })}</Text>
                <Text style={styles.cardSubtitle}>
                  {t('auth.ashaCardSubtitle', { defaultValue: 'Field visits, registrations & referrals' })}
                </Text>
              </View>
              <AppIcon name="chevron-forward" size="sm" color={colors.textMuted} />
            </TouchableOpacity>

            {/* 3. Doctor Card */}
            <TouchableOpacity
              style={styles.roleCard}
              onPress={onSelectDoctor}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t('auth.doctorCardTitle')}. ${t('auth.doctorCardSubtitle')}`}
            >
              <View style={[styles.cardIconBox, { backgroundColor: roleColors.doctor.subtle, borderColor: roleColors.doctor.border }]}>
                <AppIcon name="medical" size="md" color={roleColors.doctor.primary} />
              </View>
              <View style={styles.cardTextContent}>
                <Text style={styles.cardTitle}>{t('auth.doctorCardTitle', { defaultValue: 'Doctor / डॉक्टर' })}</Text>
                <Text style={styles.cardSubtitle}>
                  {t('auth.doctorCardSubtitle', { defaultValue: 'Clinical consultations & referrals queue' })}
                </Text>
              </View>
              <AppIcon name="chevron-forward" size="sm" color={colors.textMuted} />
            </TouchableOpacity>

            {/* 4. Pharmacist / Chemist Card */}
            <TouchableOpacity
              style={styles.roleCard}
              onPress={onSelectChemist}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t('roles.chemist', { defaultValue: 'Pharmacist / Chemist' })}. ${t('pharmacy.dashboardSubtitle', { defaultValue: 'Facility medicine inventory & prescription fulfillment' })}`}
            >
              <View style={[styles.cardIconBox, { backgroundColor: roleColors.chemist.subtle, borderColor: roleColors.chemist.primary }]}>
                <AppIcon name="hospital" size="md" color={roleColors.chemist.primary} />
              </View>
              <View style={styles.cardTextContent}>
                <Text style={styles.cardTitle}>{t('roles.chemist', { defaultValue: 'Pharmacist / Chemist' })}</Text>
                <Text style={styles.cardSubtitle}>
                  {t('pharmacy.dashboardSubtitle', { defaultValue: 'Facility medicine inventory & prescription fulfillment' })}
                </Text>
              </View>
              <AppIcon name="chevron-forward" size="sm" color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Security Reassurance Note */}
          <View style={styles.reassuranceRow}>
            <AppIcon name="shield" size="xs" color={colors.primary} />
            <Text style={styles.reassuranceText}>
              Secure encrypted health records aligned with ABDM standards
            </Text>
          </View>

          {/* Footer Actions: Help + Discreet Admin Link */}
          <View style={styles.footerContainer}>
            <TouchableOpacity
              style={styles.helpButton}
              onPress={() => setIsHelpVisible(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('auth.needHelp', { defaultValue: 'Need help signing in?' })}
            >
              <AppIcon name="help" size="xs" color={colors.textSecondary} />
              <Text style={styles.helpButtonText}>
                {t('auth.needHelp', { defaultValue: 'Need help signing in?' })}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.adminLink}
              onPress={onSelectAdmin}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Protected Administrative Access"
            >
              <AppIcon name="shield" size="xs" color={colors.textMuted} />
              <Text style={styles.adminLinkText}>
                {t('auth.adminPortalLink', { defaultValue: 'Protected Administrative Access' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Help Modal */}
      <Modal
        visible={isHelpVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsHelpVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsHelpVisible(false)}
        >
          <View style={styles.modalContainer} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconBadge}>
                <AppIcon name="help" size="sm" color={colors.primary} />
              </View>
              <Text style={styles.modalTitle}>
                {t('auth.helpModalTitle', { defaultValue: 'Access Guidance' })}
              </Text>
              <TouchableOpacity
                onPress={() => setIsHelpVisible(false)}
                style={styles.modalCloseButton}
              >
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.helpItem}>
              <Text style={styles.helpRoleTitle}>Patient / नागरिक</Text>
              <Text style={styles.helpRoleDesc}>
                Log in using your 10-digit mobile number or Patient ID and your 6-digit PIN.
              </Text>
            </View>

            <View style={styles.helpItem}>
              <Text style={styles.helpRoleTitle}>ASHA Worker / आशा</Text>
              <Text style={styles.helpRoleDesc}>
                Log in using your ASHA ID or registered phone number and PIN.
              </Text>
            </View>

            <View style={styles.helpItem}>
              <Text style={styles.helpRoleTitle}>Doctor / डॉक्टर</Text>
              <Text style={styles.helpRoleDesc}>
                Sign in using your assigned Doctor ID or official email with your password.
              </Text>
            </View>

            <AppButton
              title={t('common.close', { defaultValue: 'Got It' })}
              onPress={() => setIsHelpVisible(false)}
              size="md"
              style={{ marginTop: spacing.md }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  cardContainer: {
    width: '100%',
    maxWidth: MAX_AUTH_WIDTH,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginVertical: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  logoBadge: {
    width: 28,
    height: 28,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  brandName: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  languagePill: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    padding: 2,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  langOption: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
  },
  langOptionActive: {
    backgroundColor: colors.primary,
  },
  langText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  langTextActive: {
    color: colors.textOnPrimary,
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  heroLogo: {
    marginBottom: spacing.xs,
  },
  heroTitle: {
    ...typography.pageTitle,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  heroSubtitle: {
    ...typography.body,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  cardsContainer: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  cardIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  cardTextContent: {
    flex: 1,
  },
  cardTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  cardSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  reassuranceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    marginBottom: spacing.md,
  },
  reassuranceText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  footerContainer: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  helpButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  helpButtonText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  adminLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
  },
  adminLinkText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalContainer: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.sm,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    flex: 1,
  },
  modalCloseButton: {
    padding: 4,
  },
  helpItem: {
    marginBottom: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  helpRoleTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  helpRoleDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
});
