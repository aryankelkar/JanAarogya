/**
 * Dedicated Post-Save ASHA Clinical Decision Support & Assessment Result Screen.
 * 
 * V2 ARCHITECTURAL INVARIANTS:
 * 1. Post-Save ONLY: Renders strictly after encounter is validated and persisted in SQLite WAL.
 * 2. SINGLE RISK ENGINE EXECUTION: Reads the already-persisted RiskAssessment + derived next action.
 *    Does NOT independently re-run riskEngine or nextActionResolver.
 * 3. EXACT ENCOUNTER IDENTITY: Loads the exact encounter by `encounterId`. Never falls back to latest encounter.
 * 4. ANTI-GUESSING GUARD: If exact encounter cannot be loaded, renders truthful "Assessment result unavailable".
 * 5. TRUTHFUL CLINICAL FINDINGS: Unmeasured vitals display "Not recorded"; never 0, N/A, or fabricated values.
 * 6. FRONTLINE PROVENANCE: Clearly indicates "ASHA Observation · Recorded by Frontline ASHA Worker".
 * 7. EXACT REFERRAL LINKAGE: "Refer to Doctor" passes persisted `encounterId` to preserve cross-device linkage.
 * 8. READ-ONLY PRESENTATION: No live editing of values on this screen.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../../../components/layout/AppHeader';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import {
  encounterRepository,
  careEpisodeRepository,
} from '../../../storage';
import {
  Patient,
  Encounter,
  Vitals,
  SymptomRecord,
  RiskAssessment,
  AccessBarrierType,
} from '../../../types/domain';
import {
  CheckingReason,
  VISIT_FOCUS_CONFIGS,
} from '../config/visitFocusConfig';
import { ACCESS_BARRIERS_OPTIONS } from './RecordVitalsScreen';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { useSessionStore } from '../../../core/sessionStore';
import { logger } from '../../../core/logger';

export interface VisitAssessmentResultScreenProps {
  encounterId: string;
  patient: Patient;
  careEpisodeId?: string;
  visitFocus?: CheckingReason;
  createdCareNeedId?: string;
  onDone: () => void;
  onNavigateToCreateReferral?: (
    patient: Patient,
    careNeedId?: string,
    encounterId?: string,
    careEpisodeId?: string,
    visitFocus?: CheckingReason
  ) => void;
  onEditVisit?: () => void;
}

export const VisitAssessmentResultScreen: React.FC<VisitAssessmentResultScreenProps> = ({
  encounterId,
  patient,
  careEpisodeId,
  visitFocus,
  createdCareNeedId,
  onDone,
  onNavigateToCreateReferral,
  onEditVisit: _onEditVisit,
}) => {
  const { t } = useTranslation();
  const isOnline = useSessionStore((state) => state.isOnline);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [persistedEncounter, setPersistedEncounter] = useState<Encounter | null>(null);
  const [persistedVitals, setPersistedVitals] = useState<Vitals | null>(null);
  const [persistedRepeatVitals, setPersistedRepeatVitals] = useState<Vitals | null>(null);
  const [persistedSymptoms, setPersistedSymptoms] = useState<SymptomRecord[]>([]);
  const [persistedRisk, setPersistedRisk] = useState<RiskAssessment | null>(null);
  const [persistedBarriers, setPersistedBarriers] = useState<AccessBarrierType[]>([]);

  // Load exact persisted encounter and relational records
  useEffect(() => {
    let isMounted = true;

    async function loadSavedEncounter() {
      setIsLoading(true);
      setLoadError(null);

      try {
        if (!encounterId) {
          throw new Error('No encounter identifier provided.');
        }

        // 1. Load exact encounter (ANTI-GUESSING: Never query latest encounter)
        const encounter = await encounterRepository.getById(encounterId);
        if (!encounter) {
          throw new Error('Encounter record not found on this device.');
        }

        // 2. Load exact vitals and symptoms for this encounter
        const [vitalsList, symptomsList, riskRecord] = await Promise.all([
          encounterRepository.getVitalsByEncounter(encounterId),
          encounterRepository.getSymptomsByEncounter(encounterId),
          encounterRepository.getRiskAssessmentByEncounter(encounterId),
        ]);

        // 3. Load access barriers from care episode if linked
        let barriers: AccessBarrierType[] = [];
        const targetEpisodeId = careEpisodeId || encounter.careEpisodeId;
        if (targetEpisodeId) {
          try {
            const episode = await careEpisodeRepository.getEpisodeById(targetEpisodeId);
            if (episode?.accessBarriers) {
              barriers = episode.accessBarriers.map((b) => b.type);
            }
          } catch (epErr) {
            logger.warn('VisitAssessmentResultScreen', 'Could not load episode access barriers', { error: String(epErr) });
          }
        }

        if (isMounted) {
          setPersistedEncounter(encounter);
          setPersistedVitals(vitalsList.length > 0 ? vitalsList[0] : null);
          setPersistedRepeatVitals(vitalsList.length > 1 ? vitalsList[1] : null);
          setPersistedSymptoms(symptomsList);
          setPersistedRisk(riskRecord);
          setPersistedBarriers(barriers);
        }
      } catch (err: any) {
        logger.error('VisitAssessmentResultScreen', 'Failed loading exact assessment result', {
          encounterId,
          error: String(err),
        });
        if (isMounted) {
          setLoadError(err.message || 'Assessment result unavailable');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadSavedEncounter();
    return () => {
      isMounted = false;
    };
  }, [encounterId, careEpisodeId]);

  // Patient display details
  const fullName = `${patient.demographics.firstName || ''} ${patient.demographics.lastName || ''}`.trim() || 'Patient';
  const genderLabel = patient.demographics.gender === 'female' ? 'Female' : patient.demographics.gender === 'male' ? 'Male' : 'Other';
  const villageName = patient.demographics.village || 'Field Area';

  const activeFocus: CheckingReason = visitFocus || 'GENERAL';
  const focusConfig = VISIT_FOCUS_CONFIGS[activeFocus] || VISIT_FOCUS_CONFIGS.GENERAL;

  // Persisted CDSS data
  const riskTier = persistedRisk?.tier || 'low';
  const explanation = persistedRisk?.explanation || t('assessmentResult.notRecorded', { defaultValue: 'No clinical flags detected.' });
  const recommendedAction = persistedRisk?.recommendedAction || t('triage.protocols.generalRoutine', { defaultValue: 'Routine community monitoring. Re-check vitals in 30 days.' });
  const nextAction = persistedRisk?.nextAction;

  // TTS Narration text
  const speechText = useMemo(() => {
    const parts: string[] = [
      `Visit assessment report for ${fullName}.`,
      `Protocol evaluation: ${riskTier.toUpperCase()} risk.`,
      explanation,
      `Suggested action: ${recommendedAction}.`,
    ];
    if (nextAction?.titleDefault) {
      parts.push(`Recommended next action: ${nextAction.titleDefault}.`);
    }
    return parts.join(' ');
  }, [fullName, riskTier, explanation, recommendedAction, nextAction]);

  // Loading State
  if (isLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>
          {t('assessmentResult.loading', { defaultValue: 'Loading assessment result...' })}
        </Text>
      </View>
    );
  }

  // Error / Truthful Unavailable State (Anti-Guessing Guard)
  if (loadError || !persistedEncounter) {
    return (
      <View style={styles.container}>
        <AppHeader
          title={t('assessmentResult.screenTitle', { defaultValue: 'Visit Assessment Result' })}
          onBack={onDone}
        />
        <View style={styles.errorContent}>
          <View style={styles.errorIconWrap}>
            <AppIcon name="warning" size="lg" color={colors.danger} />
          </View>
          <Text style={styles.errorTitle}>
            {t('assessmentResult.resultUnavailable', { defaultValue: 'Assessment result unavailable' })}
          </Text>
          <Text style={styles.errorDesc}>
            {t('assessmentResult.resultUnavailableDesc', {
              defaultValue: 'The requested assessment record could not be loaded from device storage.',
            })}
          </Text>
          <Text style={styles.errorEncounterId}>Encounter ID: {encounterId}</Text>
          <AppButton
            title={t('assessmentResult.backToProfile', { defaultValue: 'Back to Patient Profile' })}
            variant="primary"
            size="lg"
            onPress={onDone}
            style={{ marginTop: spacing.lg, minWidth: 220 }}
          />
        </View>
      </View>
    );
  }

  const sys = persistedRepeatVitals?.systolicBp ?? persistedVitals?.systolicBp;
  const dia = persistedRepeatVitals?.diastolicBp ?? persistedVitals?.diastolicBp;

  return (
    <View style={styles.container}>
      <AppHeader
        title={t('assessmentResult.screenTitle', { defaultValue: 'Visit Assessment Result' })}
        subtitle={`${fullName} (${patient.demographics.age} yrs · ${genderLabel})`}
        onBack={onDone}
        rightAction={<AudioGuidanceButton textToSpeak={speechText} compact />}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 1. PROVENANCE BANNER */}
        <View style={styles.provenanceBanner}>
          <AppIcon name="shield" size="xs" color={colors.primaryDark} />
          <Text style={styles.provenanceText}>
            {t('assessmentResult.provenanceBanner', {
              defaultValue: 'ASHA Observation · Recorded by Frontline ASHA Worker',
            })}
          </Text>
          <View style={styles.savedPill}>
            <View style={[styles.savedDot, { backgroundColor: isOnline ? colors.success : colors.warning }]} />
            <Text style={styles.savedPillText}>
              {t('assessmentResult.savedOnDevice', { defaultValue: 'Saved on device' })}
            </Text>
          </View>
        </View>

        {/* 2. PATIENT & VISIT CONTEXT CARD */}
        <View style={styles.card}>
          <View style={styles.patientRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.patientName}>{fullName}</Text>
              <Text style={styles.patientMeta}>
                {patient.demographics.age} yrs · {genderLabel} · {villageName}
              </Text>
              <Text style={styles.patientIdText}>Patient ID: {patient.patientIdentifier}</Text>
            </View>
            <View style={styles.focusBadge}>
              <Text style={styles.focusBadgeLabel}>
                {t('assessmentResult.visitFocusLabel', { defaultValue: 'Focus' })}: {focusConfig.title}
              </Text>
            </View>
          </View>
        </View>

        {/* 3. CLINICAL DECISION SUPPORT CARD (READ-ONLY) */}
        <View
          style={[
            styles.cdssCard,
            riskTier === 'emergency' || riskTier === 'high'
              ? styles.cdssCardDanger
              : riskTier === 'medium'
              ? styles.cdssCardWarning
              : styles.cdssCardSuccess,
          ]}
        >
          <View style={styles.cdssHeaderRow}>
            <View style={styles.cdssTitleBadge}>
              <AppIcon
                name={riskTier === 'emergency' || riskTier === 'high' ? 'danger' : riskTier === 'medium' ? 'warning' : 'check'}
                size="sm"
                color={
                  riskTier === 'emergency' || riskTier === 'high'
                    ? colors.dangerText
                    : riskTier === 'medium'
                    ? colors.warningText
                    : colors.successText
                }
              />
              <View>
                <Text style={styles.cdssPreLabel}>
                  {t('assessmentResult.cdssHeader', { defaultValue: 'CLINICAL DECISION SUPPORT — ADVISORY' })}
                </Text>
                <Text style={styles.cdssNotice}>
                  {t('assessmentResult.cdssSub', { defaultValue: 'NOT A DIAGNOSIS · PROTOCOL GUIDANCE' })}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.riskPill,
                riskTier === 'emergency' || riskTier === 'high'
                  ? styles.riskPillDanger
                  : riskTier === 'medium'
                  ? styles.riskPillWarning
                  : styles.riskPillSuccess,
              ]}
            >
              <Text style={styles.riskPillText}>
                {riskTier === 'emergency'
                  ? t('assessmentResult.emergencyRisk', { defaultValue: 'EMERGENCY' })
                  : riskTier === 'high'
                  ? t('assessmentResult.highRisk', { defaultValue: 'HIGH RISK' })
                  : riskTier === 'medium'
                  ? t('assessmentResult.moderateRisk', { defaultValue: 'MODERATE RISK' })
                  : t('assessmentResult.routineRisk', { defaultValue: 'ROUTINE RISK' })}
              </Text>
            </View>
          </View>

          <View style={styles.cdssReasonBox}>
            <Text style={styles.cdssReasonTitle}>
              {t('assessmentResult.observationReasoning', { defaultValue: 'Observation Summary & Reasoning:' })}
            </Text>
            <Text style={styles.cdssReasonText}>{explanation}</Text>
          </View>

          <View style={styles.protocolBox}>
            <Text style={styles.protocolTitle}>
              {t('assessmentResult.suggestedProtocolAction', { defaultValue: 'Suggested Protocol Action:' })}
            </Text>
            <Text style={styles.protocolText}>{recommendedAction}</Text>
          </View>
        </View>

        {/* 4. RECOMMENDED NEXT ACTION CARD */}
        {nextAction && (
          <View
            style={[
              styles.nextActionCard,
              nextAction.isEmergency
                ? styles.nextActionCardDanger
                : nextAction.isReferralRecommended
                ? styles.nextActionCardWarning
                : styles.nextActionCardSuccess,
            ]}
          >
            <View style={styles.nextActionHeaderRow}>
              <View style={styles.nextActionTitleGroup}>
                <AppIcon
                  name={nextAction.isEmergency ? 'danger' : nextAction.isReferralRecommended ? 'hospital' : 'check'}
                  size="sm"
                  color={
                    nextAction.isEmergency
                      ? colors.dangerText
                      : nextAction.isReferralRecommended
                      ? colors.warningText
                      : colors.successText
                  }
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.nextActionPre}>
                    {t('assessmentResult.recommendedNextAction', { defaultValue: 'RECOMMENDED NEXT ACTION' })}
                  </Text>
                  <Text style={styles.nextActionTitle}>
                    {t(nextAction.titleKey, { defaultValue: nextAction.titleDefault })}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.nextActionBadge,
                  nextAction.isEmergency
                    ? styles.nextActionBadgeDanger
                    : nextAction.isReferralRecommended
                    ? styles.nextActionBadgeWarning
                    : styles.nextActionBadgeSuccess,
                ]}
              >
                <Text style={styles.nextActionBadgeText}>
                  {nextAction.isEmergency ? 'EMERGENCY' : nextAction.isReferralRecommended ? 'REFERRAL' : 'MONITORING'}
                </Text>
              </View>
            </View>

            <Text style={styles.nextActionExplanation}>
              {t(nextAction.descriptionKey, { defaultValue: nextAction.descriptionDefault })}
            </Text>
          </View>
        )}

        {/* 5. RECORDED PHYSIOLOGICAL FINDINGS */}
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>
            {t('assessmentResult.recordedFindings', { defaultValue: 'Recorded Findings' })}
          </Text>

          <View style={styles.findingsGrid}>
            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Blood Pressure</Text>
              <Text style={styles.findingValue}>
                {sys && dia ? `${sys}/${dia} mmHg` : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
              {persistedRepeatVitals && (
                <Text style={styles.findingSub}>
                  Repeat BP (Initial: {persistedVitals?.systolicBp}/{persistedVitals?.diastolicBp})
                </Text>
              )}
            </View>

            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Pulse Rate</Text>
              <Text style={styles.findingValue}>
                {persistedVitals?.heartRate ? `${persistedVitals.heartRate} bpm` : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
            </View>

            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Oxygen (SpO₂)</Text>
              <Text style={styles.findingValue}>
                {persistedVitals?.spO2 ? `${persistedVitals.spO2}%` : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
            </View>

            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Body Temperature</Text>
              <Text style={styles.findingValue}>
                {persistedVitals?.temperatureCelsius
                  ? `${persistedVitals.temperatureCelsius}°C`
                  : persistedVitals?.temperatureFahrenheit
                    ? `${(((persistedVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1)}°C (${persistedVitals.temperatureFahrenheit}°F)`
                    : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
            </View>

            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Blood Glucose</Text>
              <Text style={styles.findingValue}>
                {persistedVitals?.bloodGlucoseMgDl
                  ? `${persistedVitals.bloodGlucoseMgDl} mg/dL`
                  : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
            </View>

            <View style={styles.findingTile}>
              <Text style={styles.findingLabel}>Respiratory Rate</Text>
              <Text style={styles.findingValue}>
                {persistedVitals?.respiratoryRate
                  ? `${persistedVitals.respiratoryRate} /min`
                  : t('assessmentResult.notRecorded', { defaultValue: 'Not recorded' })}
              </Text>
            </View>
          </View>
        </View>

        {/* 6. REPORTED SYMPTOMS */}
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>
            {t('assessmentResult.symptomsTitle', { defaultValue: 'Reported Symptoms' })}
          </Text>

          {persistedSymptoms.length === 0 ? (
            <Text style={styles.emptyNote}>
              {t('assessmentResult.noSymptoms', { defaultValue: 'No acute symptoms reported today.' })}
            </Text>
          ) : (
            <View style={styles.symptomsList}>
              {persistedSymptoms.map((s) => (
                <View key={s.id} style={styles.symptomItem}>
                  <View style={styles.symptomDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.symptomDesc}>{s.description}</Text>
                    <Text style={styles.symptomMeta}>
                      Severity: {s.severity?.toUpperCase()}
                      {s.durationDays ? ` · Duration: ${s.durationDays} day(s)` : ''}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* 7. ACCESS CONSIDERATIONS */}
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>
            {t('assessmentResult.accessConsiderations', { defaultValue: 'Access Considerations' })}
          </Text>

          {persistedBarriers.length === 0 ? (
            <Text style={styles.emptyNote}>
              {t('assessmentResult.noBarriers', { defaultValue: 'No access barriers reported.' })}
            </Text>
          ) : (
            <View style={styles.barriersWrap}>
              {persistedBarriers.map((barrierId) => {
                const opt = ACCESS_BARRIERS_OPTIONS.find((b) => b.id === barrierId);
                return (
                  <View key={barrierId} style={styles.barrierBadge}>
                    <AppIcon name="location" size="xs" color={colors.primaryDark} />
                    <Text style={styles.barrierBadgeText}>{opt?.label || barrierId}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* 8. READ-ONLY ACTION FOOTER */}
      <View style={styles.footer}>
        {onNavigateToCreateReferral && (
          <AppButton
            title={t('assessmentResult.referToDoctor', { defaultValue: 'Refer to Doctor' })}
            variant="outline"
            size="lg"
            onPress={() => {
              onNavigateToCreateReferral(
                patient,
                createdCareNeedId,
                persistedEncounter.id,
                persistedEncounter.careEpisodeId,
                activeFocus
              );
            }}
            style={{ flex: 1 }}
          />
        )}

        <AppButton
          title={t('assessmentResult.saveAndClose', { defaultValue: 'Save & Close' })}
          variant="primary"
          size="lg"
          onPress={onDone}
          style={{ flex: onNavigateToCreateReferral ? 1 : 2 }}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  errorIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.dangerBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  errorTitle: {
    ...typography.h2,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  errorDesc: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    maxWidth: 320,
  },
  errorEncounterId: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 100,
    gap: spacing.md,
  },
  provenanceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderLight,
    gap: spacing.xs,
  },
  provenanceText: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '600',
    flex: 1,
  },
  savedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  savedDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  savedPillText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  patientRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  patientName: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  patientMeta: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: 2,
  },
  patientIdText: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  focusBadge: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  focusBadgeLabel: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  cdssCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1.5,
  },
  cdssCardDanger: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  cdssCardWarning: {
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBg,
  },
  cdssCardSuccess: {
    borderColor: colors.successBorder,
    backgroundColor: colors.successBg,
  },
  cdssHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  cdssTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  cdssPreLabel: {
    ...typography.caption,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  cdssNotice: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  riskPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadius.pill,
  },
  riskPillDanger: {
    backgroundColor: colors.danger,
  },
  riskPillWarning: {
    backgroundColor: colors.warning,
  },
  riskPillSuccess: {
    backgroundColor: colors.success,
  },
  riskPillText: {
    ...typography.caption,
    color: colors.textOnPrimary,
    fontWeight: '800',
    fontSize: 11,
  },
  cdssReasonBox: {
    marginBottom: spacing.sm,
    padding: spacing.xs,
  },
  cdssReasonTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  cdssReasonText: {
    ...typography.body,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  protocolBox: {
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  protocolTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  protocolText: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  nextActionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1.5,
  },
  nextActionCardDanger: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  nextActionCardWarning: {
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBg,
  },
  nextActionCardSuccess: {
    borderColor: colors.successBorder,
    backgroundColor: colors.successBg,
  },
  nextActionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  nextActionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  nextActionPre: {
    ...typography.caption,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: colors.textSecondary,
    fontSize: 10,
  },
  nextActionTitle: {
    ...typography.h3,
    fontSize: 15,
    color: colors.textPrimary,
  },
  nextActionBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: layout.borderRadius.pill,
  },
  nextActionBadgeDanger: {
    backgroundColor: colors.danger,
  },
  nextActionBadgeWarning: {
    backgroundColor: colors.warning,
  },
  nextActionBadgeSuccess: {
    backgroundColor: colors.success,
  },
  nextActionBadgeText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '800',
    color: colors.textOnPrimary,
  },
  nextActionExplanation: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 20,
    marginTop: spacing.xxs,
  },
  cardSectionTitle: {
    ...typography.h3,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  findingsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  findingTile: {
    width: '48%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  findingLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  findingValue: {
    ...typography.h3,
    fontSize: 14,
    color: colors.textPrimary,
  },
  findingSub: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
  },
  emptyNote: {
    ...typography.body,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  symptomsList: {
    gap: spacing.xs,
  },
  symptomItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  symptomDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: 6,
  },
  symptomDesc: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  symptomMeta: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  barriersWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  barrierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  barrierBadgeText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
