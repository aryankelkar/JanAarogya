/**
 * Security & Data Protection Modal — Version 3.0.
 *
 * Explains factual security protections without excessive technical jargon.
 *
 * Aligned with Design.md §4, PRD.md §13, and Security Architecture.
 */

import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView } from 'react-native';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface SecurityPrivacyModalProps {
  visible: boolean;
  onClose: () => void;
  role: string;
}

export const SecurityPrivacyModal: React.FC<SecurityPrivacyModalProps> = ({
  visible,
  onClose,
  role,
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          <View style={styles.headerRow}>
            <View style={styles.headerTitleGroup}>
              <AppIcon name="shield" size="sm" color={colors.primaryDark} />
              <Text style={styles.titleText}>Security & Data Protection</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }} accessibilityLabel="Close">
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent}>
            {/* 1. Account Security */}
            <View style={styles.featureBlock}>
              <View style={styles.featureHeader}>
                <AppIcon name="check" size="xs" color={colors.success} />
                <Text style={styles.featureTitle}>Protected Account Authentication</Text>
              </View>
              <Text style={styles.featureBody}>
                {role === 'doctor' || role === 'chemist' || role === 'admin'
                  ? 'Your account is protected using an encrypted password with secure authentication standards. Plaintext passwords are never stored.'
                  : 'Your account is protected using a 6-digit PIN with multi-round cryptographic hashing. Plaintext PINs are never stored.'}
              </Text>
            </View>

            {/* 2. Offline-First Storage */}
            <View style={styles.featureBlock}>
              <View style={styles.featureHeader}>
                <AppIcon name="offline" size="xs" color={colors.primaryDark} />
                <Text style={styles.featureTitle}>Local Offline-First Storage</Text>
              </View>
              <Text style={styles.featureBody}>
                All clinical consultations, visits, and referrals are safely stored locally on this device. You can record care even with zero network connectivity.
              </Text>
            </View>

            {/* 3. Jurisdictional Authorization */}
            <View style={styles.featureBlock}>
              <View style={styles.featureHeader}>
                <AppIcon name="hospital" size="xs" color={colors.primaryDark} />
                <Text style={styles.featureTitle}>
                  {role === 'patient' ? 'Patient Data Privacy' : 'Facility-Scoped Authorization'}
                </Text>
              </View>
              <Text style={styles.featureBody}>
                {role === 'patient'
                  ? 'Your medical history and care events are accessible only by you and your authorized treating healthcare team.'
                  : 'Clinical cases and referrals are strictly restricted to your authorized health facility and catchment jurisdiction.'}
              </Text>
            </View>

            {/* 4. Encrypted Cloud Synchronization */}
            <View style={styles.featureBlock}>
              <View style={styles.featureHeader}>
                <AppIcon name="sync" size="xs" color={colors.success} />
                <Text style={styles.featureTitle}>Encrypted Cloud Sync</Text>
              </View>
              <Text style={styles.featureBody}>
                When internet connectivity is available, queued records sync seamlessly over secure encrypted channels with strict health authority access controls.
              </Text>
            </View>
          </ScrollView>

          <AppButton title="Got it" size="md" variant="primary" onPress={onClose} style={{ marginTop: 4 }} />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  titleText: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  scrollContent: {
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  featureBlock: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  featureHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  featureTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  featureBody: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
});
