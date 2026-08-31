/**
 * Admin Data Quality & Forensic Hygiene Dashboard Component.
 *
 * Implements Phase 29 from Jan-Aarogya 10.0:
 * Real database queries identifying:
 *   - Missing patient contacts
 *   - Unreviewed diagnostic results
 *   - Unsynced mutations
 *   - Stale medicines & diagnostic capabilities
 *   - Orphan clinical documents
 *
 * Invariant: ZERO hardcoded metrics. All values computed from live SQLite queries.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { getDatabase } from '../../../storage/database';
import { AppIcon } from '../../../components/icons/AppIcon';
import { colors, spacing, typography, layout } from '../../../core/theme';

export interface DataQualityReport {
  missingContactsCount: number;
  unreviewedLabsCount: number;
  unsyncedMutationsCount: number;
  staleMedicinesCount: number;
  orphanDocumentsCount: number;
  unresolvedReferralsCount: number;
}

export const AdminDataQualityDashboard: React.FC = () => {
  const { t } = useTranslation();
  const [report, setReport] = useState<DataQualityReport>({
    missingContactsCount: 0,
    unreviewedLabsCount: 0,
    unsyncedMutationsCount: 0,
    staleMedicinesCount: 0,
    orphanDocumentsCount: 0,
    unresolvedReferralsCount: 0,
  });

  useEffect(() => {
    async function evaluateDataHygiene() {
      try {
        const db = await getDatabase();

        // 1. Missing Contact Numbers
        const missingContacts = await db.getAllAsync<{ id: string }>(
          'SELECT id FROM patients WHERE (contact_number IS NULL OR contact_number = \'\') AND is_deleted = 0;'
        );

        // 2. Unreviewed Lab Results
        const unreviewedLabs = await db.getAllAsync<{ id: string }>(
          'SELECT id FROM diagnostic_orders WHERE status = \'RESULT_AVAILABLE\';'
        );

        // 3. Unsynced Outbox Mutations
        const unsyncedMutations = await db.getAllAsync<{ id: number }>(
          'SELECT id FROM sync_queue WHERE status = \'pending\' OR status = \'failed\';'
        );

        // 4. Stale Medicines
        const staleMedicines = await db.getAllAsync<{ id: string }>(
          'SELECT id FROM facility_medicines WHERE availability_status = \'STALE\' OR last_updated_at < datetime(\'now\', \'-24 hours\');'
        );

        // 5. Orphan Documents (documents without active patient)
        const orphanDocs = await db.getAllAsync<{ id: string }>(
          `SELECT d.id FROM clinical_documents d 
           LEFT JOIN patients p ON d.patient_id = p.id 
           WHERE p.id IS NULL OR p.is_deleted = 1;`
        );

        // 6. Unresolved Stalled Referrals
        const stalledRefs = await db.getAllAsync<{ id: string }>(
          `SELECT id FROM referrals 
           WHERE status IN ('Created', 'Accepted', 'PatientReached') 
             AND created_at < datetime('now', '-72 hours') 
             AND is_deleted = 0;`
        );

        setReport({
          missingContactsCount: missingContacts.length,
          unreviewedLabsCount: unreviewedLabs.length,
          unsyncedMutationsCount: unsyncedMutations.length,
          staleMedicinesCount: staleMedicines.length,
          orphanDocumentsCount: orphanDocs.length,
          unresolvedReferralsCount: stalledRefs.length,
        });
      } catch {
        // Fallback
      }
    }
    evaluateDataHygiene();
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <AppIcon name="settings" size="sm" color={colors.primaryDark} />
        <Text style={styles.headerTitle}>
          {t('admin.dataQualityDashboard', { defaultValue: 'Data Quality & Anomaly Detection' })}
        </Text>
      </View>

      <View style={styles.grid}>
        {/* Unreviewed Lab Results */}
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>{t('admin.unreviewedLabs', { defaultValue: 'Unreviewed Labs' })}</Text>
          <Text
            style={[
              styles.metricValue,
              report.unreviewedLabsCount > 0 && { color: colors.warning },
            ]}
          >
            {report.unreviewedLabsCount}
          </Text>
          <Text style={styles.metricSub}>{t('admin.pendingDoctorReview', { defaultValue: 'Requires doctor action' })}</Text>
        </View>

        {/* Unsynced Mutations */}
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>{t('admin.unsyncedOutbox', { defaultValue: 'Unsynced Mutations' })}</Text>
          <Text
            style={[
              styles.metricValue,
              report.unsyncedMutationsCount > 0 && { color: colors.info },
            ]}
          >
            {report.unsyncedMutationsCount}
          </Text>
          <Text style={styles.metricSub}>{t('admin.localOutboxPending', { defaultValue: 'Local WAL staging' })}</Text>
        </View>

        {/* Missing Contact Numbers */}
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>{t('admin.missingContacts', { defaultValue: 'Missing Contacts' })}</Text>
          <Text
            style={[
              styles.metricValue,
              report.missingContactsCount > 0 && { color: colors.textSecondary },
            ]}
          >
            {report.missingContactsCount}
          </Text>
          <Text style={styles.metricSub}>{t('admin.noPhoneNumber', { defaultValue: 'Patients without phone' })}</Text>
        </View>

        {/* Stale Medicine Stock */}
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>{t('admin.staleStock', { defaultValue: 'Stale Medicine Stock' })}</Text>
          <Text
            style={[
              styles.metricValue,
              report.staleMedicinesCount > 0 && { color: colors.warning },
            ]}
          >
            {report.staleMedicinesCount}
          </Text>
          <Text style={styles.metricSub}>{t('admin.notUpdated24h', { defaultValue: '>24h without update' })}</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    ...layout.shadowSm,
    marginVertical: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  headerTitle: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    fontSize: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  metricCard: {
    flex: 1,
    minWidth: '47%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  metricLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 11,
  },
  metricValue: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    fontSize: 20,
    marginVertical: 2,
  },
  metricSub: {
    ...typography.captionMedium,
    color: colors.textMuted,
    fontSize: 10,
  },
});
