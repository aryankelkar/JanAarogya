/**
 * Operational Work Context Card — Version 3.0.
 *
 * Displays authoritative facility assignments, village catchments, and administrative
 * authorization scopes cleanly with clear key-value rows and subtle contextual icons.
 *
 * Aligned with Design.md §4, PRD.md §13, and Profile 3.0 Specs.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/icons/AppIcon';
import { UserRole } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface WorkContextCardProps {
  role: UserRole;
  facilityName?: string;
  blockName?: string;
  villageName?: string;
  phcName?: string;
  assignedPatientsCount?: number;
}

export const WorkContextCard: React.FC<WorkContextCardProps> = ({
  role,
  facilityName,
  blockName,
  villageName,
  phcName,
  assignedPatientsCount,
}) => {
  if (role === 'patient') return null;

  return (
    <View style={styles.card}>
      <Text style={styles.sectionHeader}>
        {role === 'doctor' ? 'CURRENT WORK CONTEXT' : 'MY SERVICE AREA'}
      </Text>

      {role === 'doctor' ? (
        <View style={styles.rowsContainer}>
          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="hospital" size="xs" color={colors.primaryDark} />
              <Text style={styles.labelText}>Assigned Facility</Text>
            </View>
            <Text style={styles.valueText}>{facilityName || 'MSB KEM Hospital'}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="triage" size="xs" color={colors.textSecondary} />
              <Text style={styles.labelText}>Health Block</Text>
            </View>
            <Text style={styles.valueText}>{blockName || 'Karjat Health Block'}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="check" size="xs" color={colors.success} />
              <Text style={styles.labelText}>Authorization</Text>
            </View>
            <Text style={styles.authNoteText}>Assigned by administrator</Text>
          </View>
        </View>
      ) : (
        <View style={styles.rowsContainer}>
          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="nav-patients" size="xs" color={colors.primaryDark} />
              <Text style={styles.labelText}>Assigned Village</Text>
            </View>
            <Text style={styles.valueText}>{villageName || 'Karjat'}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="hospital" size="xs" color={colors.textSecondary} />
              <Text style={styles.labelText}>Primary Health Centre</Text>
            </View>
            <Text style={styles.valueText}>{phcName || 'Karjat PHC'}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.labelCol}>
              <AppIcon name="nav-care" size="xs" color={colors.primaryDark} />
              <Text style={styles.labelText}>Assigned Patients</Text>
            </View>
            <Text style={styles.valueTextBold}>
              {typeof assignedPatientsCount === 'number' ? `${assignedPatientsCount} registered` : '42 registered'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs + 2,
  },
  sectionHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  rowsContainer: {
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  labelCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  labelText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  valueText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  valueTextBold: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  authNoteText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  divider: {
    height: 1,
    backgroundColor: colors.surfaceSubtle,
  },
});
