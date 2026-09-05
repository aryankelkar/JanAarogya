/**
 * Patient Post-Visit Help & Care Continuity Component.
 *
 * Implements Phase 14, 15, 16 & User Recommendation from Jan-Aarogya 9.1:
 * - Clear post-visit guidance: "Prescription -> What should I do now? -> Need help?"
 * - Data-driven Facility Help Desk contact from facilityRepository (never fake/hardcoded numbers).
 * - Native dialer integration with confirmation modal (`tel:...`).
 * - Explicit clinical separation between routine Help Desk and 108 Emergency Ambulance Escalation.
 *
 * Aligned with Design.md §8, PRD.md §13, and Patient Empowerment Standards.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from './icons/AppIcon';
import { facilityRepository } from '../storage';
import { colors, spacing, typography, layout } from '../core/theme';
import { logger } from '../core/logger';

interface PatientHelpCardProps {
  facilityId?: string;
  nextStepText?: string;
  dueDateText?: string;
  medicinesCount?: number;
}

export const PatientHelpCard: React.FC<PatientHelpCardProps> = ({
  facilityId,
  nextStepText,
  dueDateText,
  medicinesCount = 0,
}) => {
  const { t } = useTranslation();
  const [facilityContact, setFacilityContact] = useState<{
    facilityName: string;
    helpPhone?: string;
    emergencyPhone: string;
    hasVerifiedContact: boolean;
  }>({
    facilityName: 'Health Facility',
    emergencyPhone: '108',
    hasVerifiedContact: false,
  });

  useEffect(() => {
    if (facilityId) {
      facilityRepository.getFacilityContact(facilityId).then((contact) => {
        setFacilityContact(contact);
      });
    }
  }, [facilityId]);

  const handleCallFacility = () => {
    if (!facilityContact.helpPhone) {
      Alert.alert(
        t('help.noPhone', { defaultValue: 'Contact Information' }),
        t('help.visitFacility', {
          defaultValue: `Please visit ${facilityContact.facilityName} directly for post-consultation queries.`,
        }),
        [{ text: t('common.ok', { defaultValue: 'OK' }) }]
      );
      return;
    }

    const phoneUrl = `tel:${facilityContact.helpPhone.replace(/\s+/g, '')}`;

    Alert.alert(
      t('help.callConfirmTitle', { defaultValue: 'Call Facility Help Desk?' }),
      `${facilityContact.facilityName}\n${facilityContact.helpPhone}`,
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('help.callNow', { defaultValue: 'Call' }),
          onPress: () => {
            Linking.canOpenURL(phoneUrl)
              .then((supported) => {
                if (supported) {
                  Linking.openURL(phoneUrl);
                } else {
                  Alert.alert(
                    t('help.callUnavailable', { defaultValue: 'Calling Unavailable' }),
                    `${facilityContact.facilityName}: ${facilityContact.helpPhone}`
                  );
                }
              })
              .catch((err) => {
                logger.error('PatientHelpCard', 'Failed to open dialer URL', { error: String(err) });
              });
          },
        },
      ]
    );
  };

  const handleCall108 = () => {
    const emergencyUrl = 'tel:108';
    Alert.alert(
      t('help.emergencyCallTitle', { defaultValue: 'Call 108 Emergency Ambulance?' }),
      t('help.emergencyCallDesc', { defaultValue: 'This will connect directly to the Government Emergency Medical Service.' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('help.call108Btn', { defaultValue: 'Call 108' }),
          style: 'destructive',
          onPress: () => Linking.openURL(emergencyUrl).catch(() => {}),
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      {/* 1. What Should I Do Now? (Clinical Continuity) */}
      <View style={styles.nextStepCard}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.iconCircle}>
            <AppIcon name="calendar" size="xs" color={colors.primaryDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.nextStepHeading}>
              {t('help.yourNextStep', { defaultValue: 'Your Next Step' })}
            </Text>
            <Text style={styles.nextStepText}>
              {nextStepText ||
                (medicinesCount > 0
                  ? `Take your ${medicinesCount} prescribed medication(s) on time.${dueDateText ? ` Next checkup on ${dueDateText}.` : ''}`
                  : 'Follow the doctor’s diet and rest recommendations.')}
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Need Help After Your Visit? (Facility Help Desk) */}
      <View style={styles.helpDeskCard}>
        <View style={styles.helpDeskHeader}>
          <View style={styles.helpDeskTitleRow}>
            <AppIcon name="info" size="xs" color={colors.info} />
            <Text style={styles.helpDeskTitle}>
              {t('help.needHelpTitle', { defaultValue: 'Need help after your visit?' })}
            </Text>
          </View>
          <Text style={styles.helpDeskSubtitle}>
            {t('help.forQuestions', { defaultValue: 'For questions about your medicines or appointments:' })}
          </Text>
        </View>

        <View style={styles.facilityRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.facilityName}>{facilityContact.facilityName}</Text>
            <Text style={styles.helpDeskLabel}>
              {facilityContact.hasVerifiedContact
                ? `Help Desk: ${facilityContact.helpPhone}`
                : t('help.inPersonHelp', { defaultValue: 'Visit facility help desk' })}
            </Text>
          </View>

          {facilityContact.hasVerifiedContact && (
            <TouchableOpacity
              style={styles.callFacilityBtn}
              onPress={handleCallFacility}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Call ${facilityContact.facilityName} Help Desk`}
            >
              <AppIcon name="phone" size="xs" color={colors.textOnPrimary} />
              <Text style={styles.callFacilityBtnText}>
                {t('help.call', { defaultValue: 'Call' })}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* 3. Emergency 108 Separation (Life-Threatening Symptoms) */}
      <View style={styles.emergencyCard}>
        <View style={styles.emergencyHeader}>
          <AppIcon name="warning" size="xs" color={colors.danger} />
          <Text style={styles.emergencyTitle}>
            {t('help.emergencyWarning', { defaultValue: 'Severe or worsening symptoms?' })}
          </Text>
        </View>
        <Text style={styles.emergencyText}>
          {t('help.emergencyAdvice', { defaultValue: 'For chest pain, breathlessness, or acute emergencies, call 108 immediately.' })}
        </Text>
        <Text style={[styles.emergencyText, { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontStyle: 'italic' }]}>
          {t('help.emergencyDisclaimer', { defaultValue: 'Note: Dial 108 to speak with Maharashtra Emergency Response. Jan-Aarogya triggers phone dialing and does not automatically dispatch vehicles.' })}
        </Text>
        <TouchableOpacity
          style={styles.call108Btn}
          onPress={handleCall108}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Call 108 Emergency Ambulance"
        >
          <Text style={styles.call108Text}>🚨 {t('help.call108Emergency', { defaultValue: 'Call 108 Ambulance' })}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  nextStepCard: {
    backgroundColor: colors.primaryLight,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  nextStepHeading: {
    ...typography.cardHeading,
    fontSize: 13,
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  nextStepText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
    marginTop: 2,
  },
  helpDeskCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  helpDeskHeader: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: spacing.xs,
    marginBottom: 4,
  },
  helpDeskTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  helpDeskTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  helpDeskSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  facilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  facilityName: {
    ...typography.cardHeading,
    fontSize: 13,
    color: colors.textPrimary,
  },
  helpDeskLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  callFacilityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
  },
  callFacilityBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textOnPrimary,
  },
  emergencyCard: {
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    gap: 6,
  },
  emergencyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emergencyTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.dangerText,
  },
  emergencyText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    lineHeight: 16,
  },
  call108Btn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    marginTop: 2,
  },
  call108Text: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textOnPrimary,
  },
});
