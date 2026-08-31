/**
 * Family Member Selector Component for Shared Household Phones.
 * Renders selectable household members with demographic confirmation safety checks.
 * Aligned with Architecture Specification §3 & PRD.md §6.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface FamilyMemberSelectorProps {
  linkedPatients: Patient[];
  activePatient: Patient | null;
  onSelectPatient: (patient: Patient) => void;
}

export const FamilyMemberSelector: React.FC<FamilyMemberSelectorProps> = ({
  linkedPatients,
  activePatient,
  onSelectPatient,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [candidatePatient, setCandidatePatient] = useState<Patient | null>(null);

  if (linkedPatients.length <= 1) {
    return null;
  }

  const handleOpenPicker = () => {
    setIsModalOpen(true);
  };

  const handleChooseCandidate = (p: Patient) => {
    setCandidatePatient(p);
  };

  const handleConfirmSwitch = () => {
    if (candidatePatient) {
      onSelectPatient(candidatePatient);
    }
    setCandidatePatient(null);
    setIsModalOpen(false);
  };

  return (
    <>
      <TouchableOpacity
        style={styles.pillContainer}
        onPress={handleOpenPicker}
        accessibilityRole="button"
        accessibilityLabel="Switch active family member"
      >
        <View style={styles.pillContent}>
          <AppIcon name="user" size="xs" color={colors.primary} style={styles.userIcon} />
          <Text style={styles.pillLabel} numberOfLines={1}>
            Viewing: {activePatient ? `${activePatient.demographics.firstName} ${activePatient.demographics.lastName}` : 'Select Member'}
          </Text>
          <AppIcon name="nav-referrals" size="xs" color={colors.primary} style={styles.switchIcon} />
        </View>
      </TouchableOpacity>

      {/* Member Selection Modal */}
      <Modal
        visible={isModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Household Family Members</Text>
              <Text style={styles.modalSubtitle}>Select patient record to view</Text>
            </View>

            <View style={styles.membersList}>
              {linkedPatients.map((p) => {
                const isSelected = candidatePatient ? candidatePatient.id === p.id : activePatient?.id === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.memberCard, isSelected && styles.memberCardActive]}
                    onPress={() => handleChooseCandidate(p)}
                    accessibilityRole="button"
                  >
                    <View style={styles.memberAvatar}>
                      <Text style={styles.memberInitials}>
                        {p.demographics.firstName[0]}
                        {p.demographics.lastName[0] || ''}
                      </Text>
                    </View>
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName}>
                        {p.demographics.firstName} {p.demographics.lastName}
                      </Text>
                      <Text style={styles.memberMeta}>
                        {p.demographics.age} yrs • {p.demographics.gender} • {p.demographics.village || 'Local'}
                      </Text>
                    </View>
                    {isSelected && (
                      <AppIcon name="check" size="sm" color={colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* UX Safety Demographic Confirmation */}
            {candidatePatient && (
              <View style={styles.safetyCard}>
                <View style={styles.safetyHeader}>
                  <AppIcon name="shield" size="xs" color={colors.primary} style={styles.safetyIcon} />
                  <Text style={styles.safetyHeaderTitle}>You are selecting:</Text>
                </View>
                <Text style={styles.safetyPatientName}>
                  {candidatePatient.demographics.firstName} {candidatePatient.demographics.lastName}
                </Text>
                <Text style={styles.safetyPatientDetails}>
                  Age {candidatePatient.demographics.age} • {candidatePatient.demographics.gender === 'female' ? 'Female' : candidatePatient.demographics.gender === 'male' ? 'Male' : 'Other'} • {candidatePatient.demographics.village}
                </Text>
              </View>
            )}

            <View style={styles.modalActions}>
              <AppButton
                title={candidatePatient && candidatePatient.id !== activePatient?.id ? 'Confirm & View Record' : 'Continue'}
                onPress={handleConfirmSwitch}
                style={styles.confirmBtn}
              />
              <AppButton
                title="Cancel"
                variant="outline"
                onPress={() => {
                  setCandidatePatient(null);
                  setIsModalOpen(false);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  pillContainer: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  pillContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userIcon: {
    marginRight: 6,
  },
  pillLabel: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
    flex: 1,
  },
  switchIcon: {
    marginLeft: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 420,
    ...layout.cardShadow,
  },
  modalHeader: {
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.sectionTitle,
    fontSize: 16,
    color: colors.textPrimary,
  },
  modalSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  membersList: {
    marginBottom: spacing.md,
  },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  memberCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  memberAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  memberInitials: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
    fontSize: 13,
  },
  memberMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 1,
  },
  safetyCard: {
    backgroundColor: colors.primarySubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.md,
  },
  safetyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  safetyIcon: {
    marginRight: 6,
  },
  safetyHeaderTitle: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
  },
  safetyPatientName: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  safetyPatientDetails: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  modalActions: {
    gap: spacing.xs,
  },
  confirmBtn: {
    marginBottom: spacing.xs,
  },
});
