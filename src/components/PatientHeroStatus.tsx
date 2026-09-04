/**
 * Patient Hero Status Banner (Level 1 Status Hierarchy).
 *
 * Provides a single, calm, authoritative focal message answering:
 * "What is my current care status right now?"
 *
 * States:
 *   - UP_TO_DATE: Reassuring calm green ("Care up to date")
 *   - FOLLOW_UP_DUE: Actionable blue/info ("Follow-up due")
 *   - MEDS_TO_COLLECT: High-visibility amber ("Medicine to collect")
 *   - REFERRAL_ACTIVE: Structured progression ("Referral in progress")
 *
 * Aligned with Patient UI/UX 2.0 Specs, sentence case, and Android Material design.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon, AppIconName } from './icons/AppIcon';
import { spacing, typography, layout } from '../core/theme';

export type HeroStatusType = 'UP_TO_DATE' | 'FOLLOW_UP_DUE' | 'MEDS_TO_COLLECT' | 'REFERRAL_ACTIVE';

export interface PatientHeroStatusProps {
  statusType: HeroStatusType;
  customTitle?: string;
  customSubtitle?: string;
  facilityName?: string;
  dueDateText?: string;
  onPress?: () => void;
  style?: object;
}

export const PatientHeroStatus: React.FC<PatientHeroStatusProps> = ({
  statusType,
  customTitle,
  customSubtitle,
  facilityName,
  dueDateText,
  onPress,
  style,
}) => {
  const { t } = useTranslation();

  const getStatusConfig = () => {
    switch (statusType) {
      case 'MEDS_TO_COLLECT':
        return {
          icon: 'medication' as AppIconName,
          title: customTitle || t('heroStatus.medsToCollectTitle', { defaultValue: 'Medicine to collect' }),
          subtitle:
            customSubtitle ||
            (facilityName
              ? t('heroStatus.medsToCollectFacilitySub', {
                  facility: facilityName,
                  defaultValue: `Collect prescribed medicines from ${facilityName} pharmacy`,
                })
              : t('heroStatus.medsToCollectSub', {
                  defaultValue: 'Collect your prescribed medicines from the clinic pharmacy',
                })),
          bg: '#FEF3C7', // Soft warm amber
          border: '#F59E0B',
          iconColor: '#B45309',
          titleColor: '#92400E',
          subColor: '#78350F',
          badgeText: t('heroStatus.actionNeeded', { defaultValue: 'Action needed' }),
        };

      case 'FOLLOW_UP_DUE':
        return {
          icon: 'calendar' as AppIconName,
          title: customTitle || t('heroStatus.followUpDueTitle', { defaultValue: 'Follow-up visit due' }),
          subtitle:
            customSubtitle ||
            (dueDateText
              ? t('heroStatus.followUpDueSub', {
                  date: dueDateText,
                  facility: facilityName ? ` at ${facilityName}` : '',
                  defaultValue: `Checkup scheduled for ${dueDateText}${facilityName ? ` at ${facilityName}` : ''}`,
                })
              : t('heroStatus.followUpCheckupSub', {
                  defaultValue: 'You have a scheduled clinical checkup due soon',
                })),
          bg: '#EFF6FF', // Soft calm blue
          border: '#3B82F6',
          iconColor: '#1D4ED8',
          titleColor: '#1E40AF',
          subColor: '#1E3A8A',
          badgeText: t('heroStatus.scheduled', { defaultValue: 'Scheduled' }),
        };

      case 'REFERRAL_ACTIVE':
        return {
          icon: 'referral' as AppIconName,
          title: customTitle || t('heroStatus.referralActiveTitle', { defaultValue: 'Referral in progress' }),
          subtitle:
            customSubtitle ||
            (facilityName
              ? t('heroStatus.referralFacilitySub', {
                  facility: facilityName,
                  defaultValue: `Care transferred to ${facilityName}`,
                })
              : t('heroStatus.referralSub', {
                  defaultValue: 'Your specialist care referral is being coordinated',
                })),
          bg: '#F0FDF4', // Soft mint / sage
          border: '#10B981',
          iconColor: '#047857',
          titleColor: '#065F46',
          subColor: '#064E3B',
          badgeText: t('heroStatus.inProgress', { defaultValue: 'In progress' }),
        };

      case 'UP_TO_DATE':
      default:
        return {
          icon: 'check' as AppIconName,
          title: customTitle || t('heroStatus.upToDateTitle', { defaultValue: 'Care up to date' }),
          subtitle:
            customSubtitle ||
            t('heroStatus.upToDateSub', {
              defaultValue: 'All prescribed medicines and visits are complete',
            }),
          bg: '#ECFDF5', // Soft serene emerald
          border: '#10B981',
          iconColor: '#059669',
          titleColor: '#065F46',
          subColor: '#047857',
          badgeText: t('heroStatus.complete', { defaultValue: 'Complete' }),
        };
    }
  };

  const config = getStatusConfig();
  const ContainerComponent = onPress ? TouchableOpacity : View;

  return (
    <ContainerComponent
      style={[
        styles.container,
        {
          backgroundColor: config.bg,
          borderColor: config.border,
        },
        style,
      ]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole={onPress ? 'button' : 'summary'}
    >
      <View style={styles.iconCircle}>
        <AppIcon name={config.icon} size="sm" color={config.iconColor} />
      </View>

      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: config.titleColor }]}>{config.title}</Text>
          <View style={[styles.pillBadge, { borderColor: config.border }]}>
            <Text style={[styles.pillText, { color: config.titleColor }]}>{config.badgeText}</Text>
          </View>
        </View>
        <Text style={[styles.subtitle, { color: config.subColor }]} numberOfLines={2}>
          {config.subtitle}
        </Text>
      </View>

      {onPress && (
        <AppIcon name="chevron-forward" size="xs" color={config.iconColor} style={styles.arrow} />
      )}
    </ContainerComponent>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  content: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  title: {
    ...typography.bodyBold,
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  pillBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  pillText: {
    ...typography.captionBold,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 12,
    lineHeight: 16,
  },
  arrow: {
    marginLeft: 2,
  },
});
