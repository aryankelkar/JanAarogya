/**
 * Doctor Referral Queue & Clinical Workstation — Version 4.0.
 *
 * Key Overhauls:
 *   1. Eliminates duplicate metric representations & vertically bloated boxes.
 *   2. Unified compact metrics summary: [ X New | Y In Progress | Z Follow-up ].
 *   3. Always-visible SQLite-backed search bar with debouncing.
 *   4. Horizontally scrollable filter pills with fixed padding preventing awkward two-line wrapping.
 *   5. Compact, actionable empty states that do not wipe out the page (with [ View All Active ] recovery CTA).
 *   6. Rapid-scan triage cards (WHO, HOW URGENT, WHY, WHERE, WHAT TO DO NEXT).
 *   7. Exactly ONE dominant primary CTA per card.
 *   8. Quick-View bottom sheet for instant clinical context without leaving queue.
 *
 * Aligned with Architecture.md §2, §10, PRD.md §10, and Doctor Module 4.0 Specs.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Alert,
  ScrollView,
  Platform,
} from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ErrorState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { SearchBar } from '../../../components/SearchBar';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { referralRepository, patientRepository, encounterRepository } from '../../../storage';
import { referralStateMachine } from '../services/referralStateMachine';
import { useSessionStore } from '../../../core/sessionStore';
import { Referral, Patient, Vitals } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface DoctorReferralQueueScreenProps {
  onSelectReferral?: (referral: Referral, patient: Patient) => void;
  onDirectIntake?: (patient: Patient) => void;
}

export const DoctorReferralQueueScreen: React.FC<DoctorReferralQueueScreenProps> = ({
  onSelectReferral,
  onDirectIntake,
}) => {
  const session = useSessionStore();
  const doctorId = session.userId || 'doctor_local';
  const doctorName = session.userName || 'Medical Officer';
  const assignedFacility = session.facilityId || 'fac_hospital_queue';
  const assignedBlock = session.assignedBlock || 'Karjat Health Block';

  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [masterReferrals, setMasterReferrals] = useState<Referral[]>([]);
  const [patientsMap, setPatientsMap] = useState<Record<string, Patient>>({});
  const [allPatientsList, setAllPatientsList] = useState<Patient[]>([]);
  const [patientVitalsMap, setPatientVitalsMap] = useState<Record<string, Vitals>>({});
  const [activeFilter, setActiveFilter] = useState<'new' | 'in_progress' | 'urgent' | 'follow_up' | 'all'>('new');
  const [searchQuery, setSearchQuery] = useState('');
  const [isWalkInModalVisible, setIsWalkInModalVisible] = useState(false);
  const [walkInSearchQuery, setWalkInSearchQuery] = useState('');
  const [metrics, setMetrics] = useState({
    newCount: 0,
    inProgressCount: 0,
    urgentCount: 0,
    followUpCount: 0,
    totalActiveCount: 0,
    needsAttentionCount: 0,
    completedTodayCount: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);

  // Quick Action Modals & State
  const [quickViewItem, setQuickViewItem] = useState<{ referral: Referral; patient: Patient } | null>(null);
  const [pendingAcceptRef, setPendingAcceptRef] = useState<Referral | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const [acceptSuccessNotice, setAcceptSuccessNotice] = useState<string | null>(null);

  // Rejection Bottom Sheet
  const [pendingRejectRef, setPendingRejectRef] = useState<Referral | null>(null);
  const [selectedRejectReason, setSelectedRejectReason] = useState('Wrong facility');
  const [customRejectNote, setCustomRejectNote] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setHasError(false);
      const [allMasterReferrals, patientList] = await Promise.all([
        referralRepository.getDoctorQueue({
          filter: 'all',
          toFacilityId: assignedFacility,
        }),
        patientRepository.getAll(),
      ]);

      const map: Record<string, Patient> = {};
      for (const p of patientList) {
        map[p.id] = p;
      }

      // Canonical Metrics derived strictly from the active dataset
      const newCount = allMasterReferrals.filter((r) =>
        ['Created', 'Routed'].includes(r.status)
      ).length;
      const inProgressCount = allMasterReferrals.filter((r) =>
        ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
      ).length;
      const urgentCount = allMasterReferrals.filter((r) =>
        (r.urgency === 'urgent' || r.urgency === 'emergency') && !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
      ).length;
      const followUpCount = allMasterReferrals.filter((r) =>
        r.status === 'Follow-up'
      ).length;
      const totalActiveCount = allMasterReferrals.length;
      const needsAttentionCount = allMasterReferrals.filter((r) =>
        (r.urgency === 'urgent' || r.urgency === 'emergency') || ['Created', 'Routed'].includes(r.status)
      ).length;

      const canonicalMetrics = {
        newCount,
        inProgressCount,
        urgentCount,
        followUpCount,
        totalActiveCount,
        needsAttentionCount,
        completedTodayCount: 0,
      };

      // Filter canonical master array by activeFilter
      let filtered = allMasterReferrals;
      if (activeFilter === 'new') {
        filtered = allMasterReferrals.filter((r) => ['Created', 'Routed'].includes(r.status));
      } else if (activeFilter === 'in_progress') {
        filtered = allMasterReferrals.filter((r) =>
          ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
        );
      } else if (activeFilter === 'urgent') {
        filtered = allMasterReferrals.filter((r) => r.urgency === 'urgent' || r.urgency === 'emergency');
      } else if (activeFilter === 'follow_up') {
        filtered = allMasterReferrals.filter((r) => r.status === 'Follow-up');
      }

      // Filter by search query if present
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        filtered = filtered.filter((r) => {
          const pat = map[r.patientId];
          const patName = pat ? `${pat.demographics.firstName} ${pat.demographics.lastName}`.toLowerCase() : '';
          const patVillage = pat?.demographics.village?.toLowerCase() || '';
          const patId = pat?.patientIdentifier?.toLowerCase() || '';
          return (
            r.id.toLowerCase().includes(q) ||
            r.reason.toLowerCase().includes(q) ||
            r.fromFacility.toLowerCase().includes(q) ||
            r.toFacility.toLowerCase().includes(q) ||
            patName.includes(q) ||
            patVillage.includes(q) ||
            patId.includes(q)
          );
        });
      }

      // Pre-fetch latest vitals for top queue cases
      const vitalsMap: Record<string, Vitals> = {};
      for (const r of filtered.slice(0, 30)) {
        try {
          const vList = await encounterRepository.getVitalsByPatient(r.patientId);
          if (vList.length > 0) {
            vitalsMap[r.patientId] = vList[0];
          }
        } catch {
          // ignore individual vitals fetch errors
        }
      }

      setReferrals(filtered);
      setMasterReferrals(allMasterReferrals);
      setPatientsMap(map);
      setAllPatientsList(patientList);
      setPatientVitalsMap(vitalsMap);
      setMetrics(canonicalMetrics);
    } catch (err) {
      logger.error('DoctorReferralQueueScreen', 'Failed to load referral queue', {
        error: String(err),
      });
      setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [activeFilter, assignedFacility, searchQuery]);

  useEffect(() => {
    loadData();

    const unsubReferrals = referralRepository.subscribe(() => {
      logger.info('DoctorReferralQueueScreen', 'Referral update event received, refreshing queue');
      loadData();
    });

    const unsubPatients = patientRepository.subscribe(() => {
      loadData();
    });

    return () => {
      unsubReferrals();
      unsubPatients();
    };
  }, [loadData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const calculateWaitingTime = (createdAt: string): string => {
    const diffMs = Date.now() - new Date(createdAt).getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `Waiting ${diffMins}m`;
    const diffHours = Math.floor(diffMins / 60);
    const remMins = diffMins % 60;
    if (diffHours < 24) {
      return remMins > 0 ? `Waiting ${diffHours}h ${remMins}m` : `Waiting ${diffHours}h`;
    }
    const diffDays = Math.floor(diffHours / 24);
    return `Referred ${diffDays}d ago`;
  };

  // Derive dynamic, data-driven Needs Attention breakdown from canonical master dataset
  const needsAttentionBreakdown = useMemo(() => {
    let emergencyCases = 0;
    let urgentCases = 0;
    let overdueCases = 0;

    for (const r of masterReferrals) {
      if (['Completed', 'Rejected', 'Cancelled'].includes(r.status)) continue;
      if (r.urgency === 'emergency') {
        emergencyCases++;
      } else if (r.urgency === 'urgent') {
        urgentCases++;
      } else if (r.status === 'Created' || r.status === 'Routed') {
        overdueCases++;
      }
    }

    let subtitle = "All cases within normal operational thresholds";
    if (emergencyCases > 0 && urgentCases === 0 && overdueCases === 0) {
      subtitle = 'Emergency cases require immediate attention';
    } else if (urgentCases > 0 && emergencyCases === 0 && overdueCases === 0) {
      subtitle = 'Urgent cases require prompt attention';
    } else if (overdueCases > 0 && emergencyCases === 0 && urgentCases === 0) {
      subtitle = `${overdueCases === 1 ? '1 case' : `${overdueCases} cases`} waiting beyond operational threshold`;
    } else if (emergencyCases > 0 || urgentCases > 0 || overdueCases > 0) {
      subtitle = 'Emergency, urgent and overdue referrals';
    }

    return {
      emergencyCases,
      urgentCases,
      overdueCases,
      subtitle,
    };
  }, [masterReferrals]);

  // Dynamic Walk-In Patient selector filter
  const filteredWalkInPatients = useMemo(() => {
    if (!walkInSearchQuery.trim()) {
      return allPatientsList.slice(0, 25);
    }
    const q = walkInSearchQuery.trim().toLowerCase();
    return allPatientsList
      .filter((p) => {
        const pName = `${p.demographics.firstName} ${p.demographics.lastName}`.toLowerCase();
        const pId = (p.patientIdentifier || '').toLowerCase();
        const pVillage = (p.demographics.village || '').toLowerCase();
        return pName.includes(q) || pId.includes(q) || pVillage.includes(q);
      })
      .slice(0, 30);
  }, [allPatientsList, walkInSearchQuery]);

  // Greeting & Doctor First Name
  const currentHour = new Date().getHours();
  const timeGreeting = currentHour < 12 ? 'Good morning' : currentHour < 17 ? 'Good afternoon' : 'Good evening';
  const doctorFirstName = doctorName.replace(/^Dr\.?\s+/i, '').split(' ')[0] || 'Doctor';

  // Humanize facility label
  const humanFacilityTitle = assignedFacility
    .replace(/^fac_/, '')
    .replace(/_sc$/, ' Sub-Centre')
    .replace(/_phc$/, ' Primary Health Centre')
    .replace(/_rh$/, ' Rural Hospital')
    .replace(/_dh$/, ' District Hospital')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  // Instant Lightweight Accept Action
  const handleInstantAccept = async (ref: Referral, patient?: Patient) => {
    setIsAccepting(true);
    setPendingAcceptRef(ref);
    try {
      const res = await referralRepository.acceptReferralWithLock(
        ref.id,
        doctorId,
        assignedFacility,
        `Referral accepted by Dr. ${doctorName}`
      );

      if (res.success && res.referral) {
        const pName = patient ? `${patient.demographics.firstName} ${patient.demographics.lastName}` : 'Patient';
        setPendingAcceptRef(null);
        setAcceptSuccessNotice(`✓ Referral accepted: ${pName} is now assigned to you.`);
        setTimeout(() => setAcceptSuccessNotice(null), 4000);
        loadData();
      } else {
        Alert.alert(
          'Referral no longer available',
          res.error || 'Another clinician may have already claimed or progressed this case.',
          [{ text: 'Refresh Queue', onPress: loadData }]
        );
        setPendingAcceptRef(null);
        loadData();
      }
    } catch (err) {
      Alert.alert('Error', String(err));
      setPendingAcceptRef(null);
    } finally {
      setIsAccepting(false);
    }
  };

  // Quick Reject Action
  const handleConfirmReject = async () => {
    if (!pendingRejectRef) return;
    const finalReason = customRejectNote.trim()
      ? `${selectedRejectReason}: ${customRejectNote.trim()}`
      : selectedRejectReason;

    setIsRejecting(true);
    try {
      const res = await referralRepository.rejectReferral(
        pendingRejectRef.id,
        doctorId,
        finalReason,
        assignedFacility
      );

      if (res.success) {
        setPendingRejectRef(null);
        setCustomRejectNote('');
        loadData();
      } else {
        Alert.alert('Rejection Error', res.error || 'Could not reject referral.');
      }
    } catch (err) {
      Alert.alert('Error', String(err));
    } finally {
      setIsRejecting(false);
    }
  };

  const totalActionablePatients = metrics.totalActiveCount;

  return (
    <AppShell>
      <AppHeader
        title="Referrals"
        subtitle={`Patients referred to ${humanFacilityTitle} · ${assignedBlock}`}
        variant="app"
        showSyncStatus
        showAccountMenu
      />

      {/* Top Clinical Workstation Control Header */}
      <View style={styles.workstationHeader}>
        <View style={styles.constrainedWidth}>
          {/* Greeting Row */}
          <View style={styles.greetingHeaderRow}>
            <Text style={styles.greetingText}>
              {timeGreeting}, Dr. {doctorFirstName}
            </Text>
            <Text style={styles.workloadSubtitle}>
              {totalActionablePatients} {totalActionablePatients === 1 ? 'patient requires action' : 'patients require action'}
            </Text>
          </View>

          {/* Operational Signal: NEEDS ATTENTION Banner */}
          {metrics.needsAttentionCount > 0 ? (
            <TouchableOpacity
              style={styles.needsAttentionBanner}
              onPress={() => {
                if (metrics.urgentCount > 0) {
                  setActiveFilter('urgent');
                } else if (metrics.newCount > 0) {
                  setActiveFilter('new');
                } else {
                  setActiveFilter('all');
                }
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${metrics.needsAttentionCount} patients need attention. ${needsAttentionBreakdown.subtitle}`}
            >
              <View style={styles.needsAttentionLeft}>
                <View style={styles.needsAttentionIconBox}>
                  <AppIcon name="warning" size="xs" color={colors.danger} />
                </View>
                <View>
                  <Text style={styles.needsAttentionTitle}>
                    ⚠ Needs attention ({metrics.needsAttentionCount})
                  </Text>
                  <Text style={styles.needsAttentionDesc}>
                    {needsAttentionBreakdown.subtitle}
                  </Text>
                </View>
              </View>
              <View style={styles.needsAttentionPill}>
                <Text style={styles.needsAttentionPillText}>View →</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.clearBanner}>
              <AppIcon name="check" size="xs" color={colors.success} />
              <Text style={styles.clearBannerText}>
                You're clear · No emergency or urgent cases
              </Text>
            </View>
          )}

          {/* Compact 3-Column Metrics Summary Row */}
          <View style={styles.compactMetricsSummaryRow}>
            <TouchableOpacity
              style={[styles.compactMetricItem, activeFilter === 'new' && styles.compactMetricItemActive]}
              onPress={() => setActiveFilter('new')}
              activeOpacity={0.7}
            >
              <Text style={[styles.compactMetricNum, activeFilter === 'new' && styles.compactMetricNumActive]}>
                {metrics.newCount}
              </Text>
              <Text style={styles.compactMetricLabel}>New</Text>
            </TouchableOpacity>

            <View style={styles.compactMetricDivider} />

            <TouchableOpacity
              style={[styles.compactMetricItem, activeFilter === 'in_progress' && styles.compactMetricItemActive]}
              onPress={() => setActiveFilter('in_progress')}
              activeOpacity={0.7}
            >
              <Text style={[styles.compactMetricNum, activeFilter === 'in_progress' && styles.compactMetricNumActive]}>
                {metrics.inProgressCount}
              </Text>
              <Text style={styles.compactMetricLabel}>In Progress</Text>
            </TouchableOpacity>

            <View style={styles.compactMetricDivider} />

            <TouchableOpacity
              style={[styles.compactMetricItem, activeFilter === 'follow_up' && styles.compactMetricItemActive]}
              onPress={() => setActiveFilter('follow_up')}
              activeOpacity={0.7}
            >
              <Text style={[styles.compactMetricNum, activeFilter === 'follow_up' && styles.compactMetricNumActive]}>
                {metrics.followUpCount}
              </Text>
              <Text style={styles.compactMetricLabel}>Follow-up</Text>
            </TouchableOpacity>
          </View>

          {/* Always Visible Search Bar + Direct Walk-In Intake CTA */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs }}>
            <View style={{ flex: 1 }}>
              <SearchBar
                placeholder="Search patient, referral ID, reason..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                containerStyle={{ marginBottom: 0 }}
              />
            </View>
            <AppButton
              title="+ Walk-In"
              size="md"
              variant="primary"
              onPress={() => setIsWalkInModalVisible(true)}
            />
          </View>

          {/* Horizontally Scrollable Filter Pills (Never Wraps) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsScroll}
          >
            {[
              { key: 'new', label: `New (${metrics.newCount})`, count: metrics.newCount },
              { key: 'in_progress', label: `In Progress (${metrics.inProgressCount})`, count: metrics.inProgressCount },
              { key: 'urgent', label: `Urgent (${metrics.urgentCount})`, count: metrics.urgentCount },
              { key: 'follow_up', label: `Follow-up (${metrics.followUpCount})`, count: metrics.followUpCount },
              { key: 'all', label: `All (${metrics.totalActiveCount})`, count: metrics.totalActiveCount },
            ].map((tab) => {
              const isActive = activeFilter === tab.key;
              const isDisabled = tab.count === 0 && tab.key !== 'all';
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[
                    styles.filterPill,
                    isActive && styles.filterPillActive,
                    isDisabled && styles.filterPillDisabled,
                  ]}
                  onPress={() => {
                    if (!isDisabled) {
                      setActiveFilter(tab.key as any);
                    }
                  }}
                  disabled={isDisabled}
                  activeOpacity={0.7}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive, disabled: isDisabled }}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      isActive && styles.filterPillTextActive,
                      isDisabled && styles.filterPillTextDisabled,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* Success Notification Banner */}
      {acceptSuccessNotice ? (
        <View style={styles.successBanner}>
          <AppIcon name="check" size="xs" color={colors.success} />
          <Text style={styles.successBannerText}>{acceptSuccessNotice}</Text>
        </View>
      ) : null}

      {/* Prioritized Patient Queue Feed */}
      {isLoading ? (
        <LoadingSkeleton count={3} type="card" />
      ) : hasError ? (
        <ErrorState
          title="Unable to load referrals"
          message="Your locally saved data is safe. Please check database connectivity."
          onRetry={loadData}
        />
      ) : (
        <FlatList
          data={referrals}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const patient = patientsMap[item.patientId];
            const vitals = patientVitalsMap[item.patientId];
            const pName = patient
              ? `${patient.demographics.firstName} ${patient.demographics.lastName}`
              : 'Patient';
            const pMeta = patient
              ? `${patient.demographics.age}F · ${patient.demographics.village || 'Karjat'}`
              : 'Karjat';
            const isEmergency = item.urgency === 'emergency';
            const isUrgent = item.urgency === 'urgent';
            const isNeedsAttention = isEmergency || isUrgent || item.status === 'Created' || item.status === 'Routed';
            const waitingText = calculateWaitingTime(item.createdAt);

            // Determine humanized status badge
            const statusLabel =
              item.status === 'Routed' || item.status === 'Created'
                ? 'Awaiting intake'
                : item.status === 'Accepted'
                ? 'Accepted'
                : item.status === 'Patient Reached'
                ? 'Patient Arrived'
                : item.status === 'In Consultation'
                ? 'In Consultation'
                : item.status === 'Follow-up'
                ? 'Follow-up'
                : item.status;

            // Determine single dominant action from centralized state machine
            const actions = referralStateMachine.getAvailableReferralActions(item, {
              id: doctorId,
              role: 'doctor',
              facilityId: assignedFacility,
            });
            const primaryAction = actions.find((a) => a.isPrimary) || actions[0];

            const handleCardAction = () => {
              if (!primaryAction) {
                if (onSelectReferral && patient) onSelectReferral(item, patient);
                return;
              }

              if (primaryAction.type === 'ACCEPT') {
                handleInstantAccept(item, patient);
              } else {
                if (onSelectReferral && patient) {
                  onSelectReferral(item, patient);
                }
              }
            };

            return (
              <TouchableOpacity
                style={[
                  styles.patientCard,
                  isEmergency && styles.patientCardEmergency,
                  isUrgent && styles.patientCardUrgent,
                ]}
                activeOpacity={0.85}
                onPress={() => onSelectReferral && patient && onSelectReferral(item, patient)}
              >
                {/* Header: Clinical Urgency Badge + Operational Attention / Waiting Time */}
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderLeftBadges}>
                    <StatusBadge
                      label={isEmergency ? 'EMERGENCY' : isUrgent ? 'URGENT' : 'ROUTINE'}
                      variant={isEmergency ? 'error' : isUrgent ? 'warning' : 'info'}
                      size="sm"
                    />
                    {isNeedsAttention && !isEmergency && !isUrgent ? (
                      <View style={styles.operationalAttentionBadge}>
                        <AppIcon name="warning" size="xs" color={colors.warningText} />
                        <Text style={styles.operationalAttentionText}>Needs attention</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.waitingDurationText, isNeedsAttention && styles.waitingDurationWarning]}>
                    {waitingText}
                  </Text>
                </View>

                {/* Patient Identity */}
                <View style={styles.patientInfoBlock}>
                  <Text style={styles.patientNameText}>{pName}</Text>
                  <Text style={styles.patientMetaText}>{pMeta}</Text>
                </View>

                {/* Clinical Indication */}
                <Text style={styles.reasonText} numberOfLines={2}>
                  {item.reason}
                </Text>

                {/* Route: Origin -> Destination */}
                <Text style={styles.routeText} numberOfLines={1}>
                  {item.fromFacility} → {item.toFacility}
                </Text>

                {/* Status Dot Line */}
                <View style={styles.statusDotRow}>
                  <View
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor:
                          item.status === 'In Consultation'
                            ? colors.primaryDark
                            : item.status === 'Accepted' || item.status === 'Patient Reached'
                            ? colors.info
                            : colors.warning,
                      },
                    ]}
                  />
                  <Text style={styles.statusDotLabel}>{statusLabel}</Text>
                </View>

                {/* Latest Relevant Vitals (Compact Pills - omitted if none) */}
                {vitals && (vitals.systolicBp || (vitals.spO2 !== undefined && vitals.spO2 !== null && String(vitals.spO2).trim() !== '' && !isNaN(Number(vitals.spO2))) || vitals.heartRate) ? (
                  <View style={styles.vitalsRow}>
                    {vitals.systolicBp && vitals.diastolicBp ? (
                      <Text style={styles.vitalItemText}>
                        BP {vitals.systolicBp}/{vitals.diastolicBp} mmHg
                        {parseInt(String(vitals.systolicBp), 10) >= 140 ? ' ↑' : ''}
                      </Text>
                    ) : null}
                    {vitals.heartRate ? (
                      <Text style={styles.vitalItemText}>Pulse {vitals.heartRate} bpm</Text>
                    ) : null}
                    {vitals.spO2 !== undefined && vitals.spO2 !== null && String(vitals.spO2).trim() !== '' && !isNaN(Number(vitals.spO2)) ? (
                      <Text style={styles.vitalItemText}>
                        SpO₂ {vitals.spO2}%{Number(vitals.spO2) < 95 ? ' ↓' : ''}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {/* Single Dominant CTA */}
                <View style={styles.cardFooterRow}>
                  {primaryAction ? (
                    <AppButton
                      title={primaryAction.label}
                      size="md"
                      variant="primary"
                      onPress={handleCardAction}
                      isLoading={isAccepting && pendingAcceptRef?.id === item.id}
                      style={styles.ctaButton}
                    />
                  ) : (
                    <AppButton
                      title="Open Case"
                      size="md"
                      variant="outline"
                      onPress={() => patient && onSelectReferral && onSelectReferral(item, patient)}
                      style={styles.ctaButton}
                    />
                  )}
                </View>
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={[colors.primaryDark]}
              tintColor={colors.primaryDark}
            />
          }
          ListEmptyComponent={
            /* Compact, Useful Empty State (Does not wipe out screen) */
            <View style={styles.compactEmptyContainer}>
              <View style={styles.compactEmptyIconBox}>
                <AppIcon name="check" size="sm" color={colors.primaryDark} />
              </View>
              <Text style={styles.compactEmptyTitle}>
                {activeFilter === 'new'
                  ? 'No new referrals'
                  : activeFilter === 'in_progress'
                  ? 'No active consultations'
                  : activeFilter === 'urgent'
                  ? 'No urgent referrals'
                  : activeFilter === 'follow_up'
                  ? 'No follow-ups due'
                  : 'No referrals found'}
              </Text>
              <Text style={styles.compactEmptyDesc}>
                {activeFilter === 'urgent'
                  ? 'There are currently no urgent or emergency cases requiring attention.'
                  : activeFilter === 'new'
                  ? 'New routed referrals will appear here automatically.'
                  : activeFilter === 'in_progress'
                  ? 'No accepted patients are currently undergoing clinical consultation.'
                  : activeFilter === 'follow_up'
                  ? 'No scheduled follow-up cases are currently pending at this facility.'
                  : 'All cases under this filter are currently completed.'}
              </Text>

              {activeFilter !== 'all' && metrics.totalActiveCount > 0 ? (
                <AppButton
                  title={`View All Active (${metrics.totalActiveCount})`}
                  size="sm"
                  variant="outline"
                  onPress={() => setActiveFilter('all')}
                  style={{ marginTop: spacing.sm }}
                />
              ) : null}
            </View>
          }
        />
      )}

      {/* Patient Quick View Bottom Sheet */}
      <Modal visible={!!quickViewItem} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.quickViewCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Patient Quick Context</Text>
              <TouchableOpacity onPress={() => setQuickViewItem(null)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {quickViewItem ? (
              <ScrollView contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.xs }}>
                <View style={styles.quickViewPatientBox}>
                  <Text style={styles.quickViewName}>
                    {quickViewItem.patient.demographics.firstName} {quickViewItem.patient.demographics.lastName}
                  </Text>
                  <Text style={styles.quickViewMeta}>
                    {quickViewItem.patient.demographics.age} yrs · {quickViewItem.patient.demographics.gender === 'male' ? 'Male' : 'Female'} · {quickViewItem.patient.demographics.village}
                  </Text>
                </View>

                <View style={styles.quickViewSection}>
                  <Text style={styles.quickViewLabel}>REFERRAL</Text>
                  <Text style={styles.quickViewText}>{quickViewItem.referral.reason}</Text>
                </View>

                <View style={styles.quickViewSection}>
                  <Text style={styles.quickViewLabel}>FROM</Text>
                  <Text style={styles.quickViewText}>{quickViewItem.referral.fromFacility}</Text>
                </View>

                {patientVitalsMap[quickViewItem.patient.id] ? (
                  <View style={styles.quickViewSection}>
                    <Text style={styles.quickViewLabel}>LATEST VITALS</Text>
                    <Text style={styles.quickViewText}>
                      BP: {patientVitalsMap[quickViewItem.patient.id].systolicBp || '--'}/{patientVitalsMap[quickViewItem.patient.id].diastolicBp || '--'} · Pulse: {patientVitalsMap[quickViewItem.patient.id].heartRate || '--'} · SpO₂: {patientVitalsMap[quickViewItem.patient.id].spO2 || '--'}%
                    </Text>
                  </View>
                ) : null}

                <View style={styles.quickViewSection}>
                  <Text style={styles.quickViewLabel}>RECENT ACTIVITY</Text>
                  <Text style={styles.quickViewSubText}>
                    Referral created {calculateWaitingTime(quickViewItem.referral.createdAt)}
                  </Text>
                </View>

                <View style={styles.modalButtonRow}>
                  <AppButton
                    title="Close"
                    variant="outline"
                    size="md"
                    onPress={() => setQuickViewItem(null)}
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    title="Open Clinical Record"
                    size="md"
                    onPress={() => {
                      const item = quickViewItem;
                      setQuickViewItem(null);
                      if (onSelectReferral) onSelectReferral(item.referral, item.patient);
                    }}
                    style={{ flex: 1.5 }}
                  />
                </View>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Structured Rejection Modal */}
      <Modal visible={!!pendingRejectRef} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.rejectModalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Reject Referral</Text>
              <TouchableOpacity onPress={() => setPendingRejectRef(null)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDesc}>
              Select a reason for rejecting this case. The referring health worker will be notified.
            </Text>

            <View style={styles.rejectReasonList}>
              {[
                'Wrong facility',
                'Capacity unavailable',
                'Duplicate referral',
                'Clinical reason',
                'Other',
              ].map((reason) => {
                const isSelected = selectedRejectReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    style={[styles.rejectReasonChip, isSelected && styles.rejectReasonChipActive]}
                    onPress={() => setSelectedRejectReason(reason)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.rejectReasonText, isSelected && styles.rejectReasonTextActive]}>
                      {reason}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <AppTextInput
              label="Additional Notes"
              placeholder="e.g. Bed capacity exhausted; redirected to Civil Hospital"
              value={customRejectNote}
              onChangeText={setCustomRejectNote}
              multiline
              numberOfLines={3}
              style={{ minHeight: 65, textAlignVertical: 'top' }}
            />

            <View style={styles.modalButtonRow}>
              <AppButton
                title="Cancel"
                variant="outline"
                size="md"
                onPress={() => setPendingRejectRef(null)}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Reject Referral"
                variant="danger"
                size="md"
                onPress={handleConfirmReject}
                isLoading={isRejecting}
                style={{ flex: 1.5 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Direct Walk-In Intake Patient Selection Modal */}
      <Modal visible={isWalkInModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.walkInModalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Direct Walk-In Intake</Text>
                <Text style={styles.modalDesc}>
                  Select a registered patient to initiate an immediate consultation.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setIsWalkInModalVisible(false);
                  setWalkInSearchQuery('');
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={{ marginVertical: spacing.xs }}>
              <SearchBar
                placeholder="Search by name, ID or village..."
                value={walkInSearchQuery}
                onChangeText={setWalkInSearchQuery}
                containerStyle={{ marginBottom: 0 }}
              />
            </View>

            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {filteredWalkInPatients.length === 0 ? (
                <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
                  <Text style={[typography.body, { color: colors.textSecondary }]}>
                    No registered patients found matching &quot;{walkInSearchQuery}&quot;.
                  </Text>
                </View>
              ) : (
                filteredWalkInPatients.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={styles.walkInPatientItem}
                    activeOpacity={0.7}
                    onPress={() => {
                      setIsWalkInModalVisible(false);
                      setWalkInSearchQuery('');
                      if (onDirectIntake) {
                        onDirectIntake(p);
                      }
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.walkInPatientName}>
                        {p.demographics.firstName} {p.demographics.lastName}
                      </Text>
                      <Text style={styles.walkInPatientMeta}>
                        {p.demographics.age} {p.demographics.gender} · {p.demographics.village || 'Karjat'} · ID: {p.patientIdentifier || p.id.slice(0, 8)}
                      </Text>
                    </View>
                    <View style={styles.walkInActionPill}>
                      <Text style={styles.walkInActionText}>Start Intake</Text>
                      <AppIcon name="arrow-forward" size="xs" color={colors.primary} />
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>

            <View style={{ marginTop: spacing.sm, alignItems: 'flex-end' }}>
              <AppButton
                title="Cancel"
                variant="outline"
                size="md"
                onPress={() => {
                  setIsWalkInModalVisible(false);
                  setWalkInSearchQuery('');
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  workstationHeader: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    alignItems: 'center',
  },
  constrainedWidth: {
    width: '100%',
    maxWidth: 1200,
  },
  greetingHeaderRow: {
    marginBottom: spacing.xs,
  },
  greetingText: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  workloadSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  needsAttentionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginVertical: 4,
  },
  needsAttentionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  needsAttentionIconBox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  needsAttentionTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.dangerText,
  },
  needsAttentionDesc: {
    ...typography.caption,
    fontSize: 10,
    color: colors.dangerText,
  },
  needsAttentionPill: {
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
  },
  needsAttentionPillText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.surface,
  },
  clearBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  clearBannerText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  compactMetricsSummaryRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginVertical: 4,
    alignItems: 'center',
  },
  compactMetricItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 2,
    borderRadius: 4,
  },
  compactMetricItemActive: {
    backgroundColor: colors.primarySubtle,
  },
  compactMetricNum: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  compactMetricNumActive: {
    color: colors.primaryDark,
  },
  compactMetricLabel: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  compactMetricDivider: {
    width: 1,
    height: 18,
    backgroundColor: colors.borderSubtle,
  },
  searchContainer: {
    position: 'relative',
    marginVertical: 4,
  },
  searchInput: {
    minHeight: 38,
  },
  searchClearBtn: {
    position: 'absolute',
    right: 12,
    top: 10,
    padding: 4,
  },
  filterPillsScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  filterPill: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterPillActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  filterPillDisabled: {
    opacity: 0.45,
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  filterPillText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  filterPillTextActive: {
    color: colors.textOnPrimary,
  },
  filterPillTextDisabled: {
    color: colors.textMuted,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.successBg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.successBorder,
  },
  successBannerText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.successText,
    flex: 1,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    gap: spacing.sm,
  },
  patientCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: 4,
  },
  patientCardEmergency: {
    borderColor: colors.danger,
    borderWidth: 1.5,
  },
  patientCardUrgent: {
    borderColor: colors.warningBorder,
    borderWidth: 1.5,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardHeaderLeftBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  operationalAttentionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    gap: 4,
  },
  operationalAttentionText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '700',
    color: colors.warningText,
  },
  waitingDurationText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  waitingDurationWarning: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  patientInfoBlock: {
    marginTop: 2,
  },
  patientNameText: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  patientMetaText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  reasonText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
    fontWeight: '500',
    marginTop: 2,
  },
  routeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 1,
  },
  statusDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusDotLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  vitalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
    marginTop: 2,
  },
  vitalItemText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  cardFooterRow: {
    marginTop: 4,
    paddingTop: 4,
  },
  ctaButton: {
    minHeight: 44,
    width: '100%',
  },
  compactEmptyContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginVertical: spacing.md,
    gap: 4,
  },
  compactEmptyIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  compactEmptyTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  compactEmptyDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  quickViewCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '80%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  quickViewPatientBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
  },
  quickViewName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  quickViewMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  quickViewSection: {
    gap: 2,
  },
  quickViewLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  quickViewText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
  },
  quickViewSubText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  modalDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  rejectModalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  rejectReasonList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginVertical: spacing.xs,
  },
  rejectReasonChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rejectReasonChipActive: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  rejectReasonText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  rejectReasonTextActive: {
    color: colors.surface,
  },
  walkInModalCard: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  walkInPatientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    borderRadius: layout.borderRadiusSm,
  },
  walkInPatientName: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  walkInPatientMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  walkInActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
  },
  walkInActionText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primary,
  },
});
