/**
 * User & Staff Account Inspection & Lifecycle Management Screen.
 * Admin can view staff details, reassign facilities/catchments, update status (Active/Suspended/Deactivated),
 * and view entity audit history. Individual clinical records remain strictly inaccessible.
 * Aligned with Architecture.md §3, §7, PRD.md §8, and Admin Security Invariants.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
  Alert,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { profileRepository } from '../../../storage/repositories/profileRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { auditEventRepository } from '../../../storage/repositories/auditEventRepository';
import { accountPatientRepository } from '../../../storage/repositories/accountPatientRepository';
import { adminService } from '../../../services/adminService';
import { useSessionStore } from '../../../core/sessionStore';
import { Profile, Patient, Facility, AuditEvent, AccountPatient } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { PinInput } from '../../../components/PinInput';
import { PasswordInput } from '../../../components/PasswordInput';
import { credentialService, CredentialTargetType } from '../../../services/credentialService';
import { logger } from '../../../core/logger';

type UserDetailsRouteProp = RouteProp<AdminStackParamList, 'UserDetails'>;
type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'UserDetails'>;

export const UserDetailsScreen: React.FC = () => {
  const route = useRoute<UserDetailsRouteProp>();
  const navigation = useNavigation<AdminNavProp>();
  const isOnline = useSessionStore((state) => state.isOnline);

  const { userId, role } = route.params;

  // Data States
  const [profile, setProfile] = useState<Profile | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const isPasswordTarget = role === 'doctor' || role === 'chemist' || profile?.role === 'doctor' || profile?.role === 'chemist';
  const [linkedAccounts, setLinkedAccounts] = useState<AccountPatient[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [facility, setFacility] = useState<Facility | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Reassign Facility Modal State
  const [isFacilityModalVisible, setIsFacilityModalVisible] = useState(false);
  const [availableFacilities, setAvailableFacilities] = useState<Facility[]>([]);
  const [facilitySearchQuery, setFacilitySearchQuery] = useState('');

  // Reassign Catchment Modal State
  const [isCatchmentModalVisible, setIsCatchmentModalVisible] = useState(false);
  const [newCatchmentVillage, setNewCatchmentVillage] = useState('');
  const [newCatchmentBlock, setNewCatchmentBlock] = useState('');

  // Action Loading
  const [isUpdating, setIsUpdating] = useState(false);

  // Reset PIN Modal State
  const [isResetPinModalVisible, setIsResetPinModalVisible] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [resetPinError, setResetPinError] = useState<string | null>(null);
  const [resetPinSuccess, setResetPinSuccess] = useState(false);
  const [isResettingPin, setIsResettingPin] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (role === 'patient') {
        const pat = await patientRepository.getById(userId);
        setPatient(pat);
        if (pat) {
          const links = await accountPatientRepository.getLinkedAccounts(pat.id);
          setLinkedAccounts(links);
        }
      } else {
        const prof = await profileRepository.getById(userId);
        setProfile(prof);
        if (prof?.facilityId) {
          const fac = await facilityRepository.getById(prof.facilityId);
          setFacility(fac);
        }
        const events = await auditEventRepository.getEventsByEntity('profiles', userId);
        setAuditEvents(events);
      }

      const allFacs = await facilityRepository.getAll();
      setAvailableFacilities(allFacs);
    } catch (err) {
      logger.error('UserDetailsScreen', 'Failed to load user details', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [userId, role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStatusChange = async (newStatus: 'active' | 'suspended' | 'deactivated') => {
    if (!isOnline) {
      Alert.alert('Offline', 'Internet connection is required to change staff account status.');
      return;
    }

    Alert.alert(
      `Confirm Status: ${newStatus.toUpperCase()}`,
      `Are you sure you want to set this staff account to ${newStatus}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            setIsUpdating(true);
            try {
              const res = await adminService.setStaffStatus(userId, newStatus);
              if (res.success) {
                await loadData();
              } else {
                Alert.alert('Failed', res.error || 'Could not update status.');
              }
            } catch (err) {
              Alert.alert('Error', String(err));
            } finally {
              setIsUpdating(false);
            }
          },
        },
      ]
    );
  };

  const handleAssignFacility = async (newFacilityId: string) => {
    if (!isOnline) {
      Alert.alert('Offline', 'Internet connection is required to reassign facilities.');
      return;
    }

    setIsUpdating(true);
    try {
      const res = await adminService.assignFacility(userId, newFacilityId);
      if (res.success) {
        setIsFacilityModalVisible(false);
        await loadData();
      } else {
        Alert.alert('Failed', res.error || 'Could not reassign facility.');
      }
    } catch (err) {
      Alert.alert('Error', String(err));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleAssignCatchment = async () => {
    if (!isOnline) {
      Alert.alert('Offline', 'Internet connection is required to reassign catchments.');
      return;
    }
    if (!newCatchmentVillage.trim()) {
      Alert.alert('Required', 'Catchment village name is required.');
      return;
    }

    setIsUpdating(true);
    try {
      const res = await adminService.assignCatchment(
        userId,
        newCatchmentVillage.trim(),
        newCatchmentBlock.trim() || undefined
      );
      if (res.success) {
        setIsCatchmentModalVisible(false);
        await loadData();
      } else {
        Alert.alert('Failed', res.error || 'Could not reassign catchment.');
      }
    } catch (err) {
      Alert.alert('Error', String(err));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDeletePatient = async () => {
    if (!patient) return;

    Alert.alert(
      'Delete Patient Record?',
      `Are you sure you want to permanently delete the patient record for ${patient.demographics.firstName} ${patient.demographics.lastName} (${patient.patientIdentifier})?\n\nThis will purge all local and synced records for this patient. This action will be logged in the immutable audit trail.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Patient',
          style: 'destructive',
          onPress: async () => {
            setIsUpdating(true);
            try {
              const res = await adminService.deletePatient(patient.id);
              if (res.success) {
                Alert.alert(
                  'Record Deleted',
                  `Patient ${patient.demographics.firstName} ${patient.demographics.lastName} has been deleted from the registry.`,
                  [
                    {
                      text: 'OK',
                      onPress: () => navigation.goBack(),
                    },
                  ]
                );
              } else {
                Alert.alert('Deletion Failed', res.error || 'Could not delete patient record.');
              }
            } catch (err) {
              Alert.alert('Error', String(err));
            } finally {
              setIsUpdating(false);
            }
          },
        },
      ]
    );
  };

  const handleDeleteStaff = async () => {
    if (!profile) return;

    const roleLabel = profile.role === 'doctor' ? 'Doctor' : profile.role === 'asha' ? 'ASHA Worker' : 'Staff Member';

    Alert.alert(
      `Permanently Delete ${roleLabel}?`,
      `Are you sure you want to permanently delete the account and profile for ${profile.name} (${profile.staffIdentifier || profile.id})?\n\nThis will remove them from the active staff directory and purge their local and remote account records. This action is irreversible and recorded in the audit trail.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Delete ${roleLabel}`,
          style: 'destructive',
          onPress: async () => {
            setIsUpdating(true);
            try {
              const res = await adminService.deleteStaff(profile.id);
              if (res.success) {
                Alert.alert(
                  'Staff Record Deleted',
                  `${roleLabel} ${profile.name} has been removed from Jan-Aarogya.`,
                  [
                    {
                      text: 'OK',
                      onPress: () => navigation.goBack(),
                    },
                  ]
                );
              } else {
                Alert.alert('Deletion Failed', res.error || 'Could not delete staff account.');
              }
            } catch (err) {
              Alert.alert('Error', String(err));
            } finally {
              setIsUpdating(false);
            }
          },
        },
      ]
    );
  };

  const handleResetPinSubmit = async () => {
    setResetPinError(null);
    if (!isOnline) {
      setResetPinError(
        isPasswordTarget
          ? 'An internet connection is required to change this password.'
          : 'An internet connection is required to change this PIN.'
      );
      return;
    }
    if (isPasswordTarget) {
      if (!newPin || newPin.length < 6) {
        setResetPinError('Password must be at least 6 characters.');
        return;
      }
      if (newPin !== confirmPin) {
        setResetPinError('Passwords do not match.');
        return;
      }
    } else {
      if (!newPin || newPin.length !== 6 || !/^\d{6}$/.test(newPin)) {
        setResetPinError('Enter a 6-digit PIN.');
        return;
      }
      if (newPin !== confirmPin) {
        setResetPinError('The PINs do not match.');
        return;
      }
      if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
        setResetPinError('Please choose a PIN that does not use repeated or sequential digits.');
        return;
      }
    }

    setIsResettingPin(true);
    try {
      const targetType: CredentialTargetType = role === 'patient'
        ? 'PATIENT'
        : (profile?.role?.toUpperCase() as any) || 'ASHA';

      const res = await credentialService.resetPin({
        targetId: role === 'patient' ? (patient?.id || userId) : (profile?.id || userId),
        targetType,
        newPin,
        reason: 'Administrator privileged credential reset',
      });

      if (res.success) {
        setResetPinSuccess(true);
        setTimeout(() => {
          setIsResetPinModalVisible(false);
          setResetPinSuccess(false);
          setNewPin('');
          setConfirmPin('');
          loadData();
        }, 1500);
      } else {
        setResetPinError(
          res.error ||
            (isPasswordTarget
              ? 'Unable to update the password right now. Please try again.'
              : 'Unable to update the PIN right now. Please try again.')
        );
      }
    } catch (err) {
      setResetPinError(
        isPasswordTarget
          ? 'Unable to update the password right now. Please try again.'
          : 'Unable to update the PIN right now. Please try again.'
      );
    } finally {
      setIsResettingPin(false);
    }
  };

  return (
    <AppShell>
      <AppHeader
        title={role === 'patient' ? 'Patient Identity Record' : 'Staff Profile & Access'}
        subtitle={role === 'patient' ? patient?.patientIdentifier || 'Patient' : profile?.staffIdentifier || 'Staff'}
        onBack={() => navigation.goBack()}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadData}>
        {/* PATIENT RECORD VIEW */}
        {role === 'patient' && patient && (
          <>
            <Section>
              <SectionHeader
                title="Demographic Information"
                subtitle="Authoritative patient identity across Jan-Aarogya"
              />

              <View style={styles.detailCard}>
                <View style={styles.detailHeader}>
                  <View style={styles.avatarCircle}>
                    <AppIcon name="user" size="md" color={colors.primary} />
                  </View>
                  <View>
                    <Text style={styles.entityName}>
                      {patient.demographics.firstName} {patient.demographics.lastName}
                    </Text>
                    <Text style={styles.entityIdHighlight}>{patient.patientIdentifier}</Text>
                  </View>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoGrid}>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Age & Gender</Text>
                    <Text style={styles.infoValue}>
                      {patient.demographics.age} years · {patient.demographics.gender}
                    </Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Registered Mobile</Text>
                    <Text style={styles.infoValue}>
                      {patient.demographics.contactNumber || 'None'}
                    </Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Village / Locality</Text>
                    <Text style={styles.infoValue}>{patient.demographics.village}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>District & Taluka</Text>
                    <Text style={styles.infoValue}>
                      {patient.demographics.district || 'Raigad'} · {patient.demographics.taluka || 'Karjat'}
                    </Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>ABHA ID</Text>
                    <Text style={styles.infoValue}>{patient.demographics.abhaId || 'Not linked'}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Database UUID</Text>
                    <Text style={styles.uuidText}>{patient.id}</Text>
                  </View>
                </View>
              </View>
            </Section>

            {/* Linked Family Accounts */}
            <Section>
              <SectionHeader
                title="Linked Shared-Phone Accounts"
                subtitle="Authorized family mappings in account_patients"
              />
              {linkedAccounts.length > 0 ? (
                linkedAccounts.map((link) => (
                  <View key={link.id} style={styles.linkCard}>
                    <AppIcon name="users" size="xs" color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.linkTitle}>Account: {link.accountId}</Text>
                      <Text style={styles.linkSub}>
                        Relationship: {link.relationship.toUpperCase()} · Primary: {link.isPrimary ? 'YES' : 'NO'}
                      </Text>
                    </View>
                  </View>
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyCardText}>No shared family mappings</Text>
                </View>
              )}
            </Section>

            {/* Security & Access: Patient Credential Reset */}
            <Section>
              <SectionHeader
                title="Security & Access"
                subtitle="Patient credential recovery & PIN reset"
              />
              <View style={styles.detailCard}>
                <View style={styles.infoGrid}>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Account Status</Text>
                    <Text style={styles.infoValue}>ACTIVE</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Credential Version</Text>
                    <Text style={styles.infoValue}>v{patient.credentialVersion || 1}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Failed Attempts</Text>
                    <Text style={styles.infoValue}>{patient.failedAuthAttempts || 0}</Text>
                  </View>
                </View>
                <View style={{ marginTop: spacing.md }}>
                  <AppButton
                    title="Reset Patient PIN"
                    variant="outline"
                    size="md"
                    onPress={() => {
                      setResetPinError(null);
                      setResetPinSuccess(false);
                      setNewPin('');
                      setConfirmPin('');
                      setIsResetPinModalVisible(true);
                    }}
                    disabled={!isOnline}
                    style={styles.actionBtn}
                  />
                </View>
              </View>
            </Section>

            {/* Administrative Record Control: Delete Patient */}
            <Section>
              <SectionHeader
                title="Administrative Record Control"
                subtitle="Permanent identity management & deletion"
              />
              <View style={styles.dangerCard}>
                <View style={styles.dangerHeader}>
                  <AppIcon name="warning" size="sm" color={colors.danger} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dangerTitle}>Delete Patient Identity Record</Text>
                    <Text style={styles.dangerSub}>
                      Permanently remove this patient from the statewide registry and purge local records. This administrative action is recorded immutably.
                    </Text>
                  </View>
                </View>

                <AppButton
                  title="Delete Patient Record"
                  variant="outline"
                  size="md"
                  onPress={handleDeletePatient}
                  isLoading={isUpdating}
                  style={styles.deleteButton}
                  textStyle={{ color: colors.danger }}
                />
              </View>
            </Section>

            {/* Clinical Access Boundary */}
            <View style={styles.securityNoticeCard}>
              <View style={styles.securityNoticeHeader}>
                <AppIcon name="shield" size="xs" color={colors.info} />
                <Text style={styles.securityNoticeTitle}>CLINICAL PRIVACY PROTECTION</Text>
              </View>
              <Text style={styles.securityNoticeBody}>
                Under Jan-Aarogya Security Policy, Administrators do not have clinical access to individual medical charts, vitals, prescriptions, or doctor notes. Clinical data is accessible only by authorized Doctors and assigned ASHA workers.
              </Text>
            </View>
          </>
        )}

        {/* STAFF RECORD VIEW (DOCTOR / ASHA / ADMIN) */}
        {role !== 'patient' && profile && (
          <>
            <Section>
              <SectionHeader
                title="Staff Account Overview"
                rightElement={
                  <StatusBadge
                    label={(profile.status || 'active').toUpperCase()}
                    variant={
                      profile.status === 'active'
                        ? 'success'
                        : profile.status === 'suspended'
                        ? 'warning'
                        : 'error'
                    }
                    size="sm"
                  />
                }
              />

              <View style={styles.detailCard}>
                <View style={styles.detailHeader}>
                  <View style={styles.avatarCircle}>
                    <AppIcon
                      name={profile.role === 'doctor' ? 'hospital' : profile.role === 'asha' ? 'users' : 'shield'}
                      size="md"
                      color={colors.primaryDark}
                    />
                  </View>
                  <View>
                    <Text style={styles.entityName}>{profile.name}</Text>
                    <Text style={styles.entityIdHighlight}>
                      {profile.staffIdentifier || `ID: ${profile.id.slice(0, 8)}`}
                    </Text>
                  </View>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoGrid}>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Role</Text>
                    <Text style={styles.infoValue}>{profile.role.toUpperCase()}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Official Email</Text>
                    <Text style={styles.infoValue}>{profile.email || 'None'}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Contact Phone</Text>
                    <Text style={styles.infoValue}>{profile.phone || 'None'}</Text>
                  </View>
                  {profile.role === 'doctor' && (
                    <View style={styles.infoItem}>
                      <Text style={styles.infoLabel}>Specialization</Text>
                      <Text style={styles.infoValue}>{profile.specialization || 'General'}</Text>
                    </View>
                  )}
                  {profile.role === 'asha' && (
                    <View style={styles.infoItem}>
                      <Text style={styles.infoLabel}>Assigned Catchment</Text>
                      <Text style={styles.infoValue}>
                        {profile.assignedCatchment || 'Not specified'}
                      </Text>
                    </View>
                  )}
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Assigned Facility</Text>
                    <Text style={styles.infoValue}>
                      {facility ? facility.name : profile.facilityId || 'Unassigned'}
                    </Text>
                  </View>
                </View>
              </View>
            </Section>

            {/* Management Actions */}
            <Section>
              <SectionHeader
                title="Administrative Actions"
                subtitle="Reassign facilities, catchments, or modify status"
              />

              <View style={styles.actionGrid}>
                <AppButton
                  title="Reassign Facility"
                  variant="outline"
                  size="md"
                  onPress={() => setIsFacilityModalVisible(true)}
                  disabled={!isOnline || isUpdating}
                  style={styles.actionBtn}
                />

                {profile.role === 'asha' && (
                  <AppButton
                    title="Reassign Catchment"
                    variant="outline"
                    size="md"
                    onPress={() => {
                      setNewCatchmentVillage(profile.assignedCatchment || '');
                      setNewCatchmentBlock(profile.assignedBlock || '');
                      setIsCatchmentModalVisible(true);
                    }}
                    disabled={!isOnline || isUpdating}
                    style={styles.actionBtn}
                  />
                )}

                {profile.status !== 'active' && (
                  <AppButton
                    title="Activate Account"
                    variant="primary"
                    size="md"
                    onPress={() => handleStatusChange('active')}
                    disabled={!isOnline || isUpdating}
                    style={styles.actionBtn}
                  />
                )}

                {profile.status === 'active' && (
                  <AppButton
                    title="Suspend Account"
                    variant="outline"
                    size="md"
                    onPress={() => handleStatusChange('suspended')}
                    disabled={!isOnline || isUpdating}
                    style={styles.actionBtn}
                  />
                )}

                {profile.status !== 'deactivated' && (
                  <AppButton
                    title="Deactivate Account"
                    variant="outline"
                    size="md"
                    onPress={() => handleStatusChange('deactivated')}
                    disabled={!isOnline || isUpdating}
                    style={styles.deactivateBtn}
                  />
                )}
              </View>
            </Section>

            {/* Security & Access: Staff Credential Reset */}
            <Section>
              <SectionHeader
                title="Security & Access"
                subtitle="Staff credential management & recovery"
              />
              <View style={styles.detailCard}>
                <View style={styles.infoGrid}>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Staff Account Status</Text>
                    <Text style={styles.infoValue}>{(profile.status || 'active').toUpperCase()}</Text>
                  </View>
                  <View style={styles.infoItem}>
                    <Text style={styles.infoLabel}>Credential Authority</Text>
                    <Text style={styles.infoValue}>Supabase Auth GoTrue</Text>
                  </View>
                </View>
                <View style={{ marginTop: spacing.md }}>
                  <AppButton
                    title={
                      isPasswordTarget
                        ? `Reset ${profile.role === 'doctor' ? 'Doctor' : 'Chemist'} Password`
                        : `Reset ${profile.role === 'asha' ? 'ASHA' : 'Staff'} PIN`
                    }
                    variant="outline"
                    size="md"
                    onPress={() => {
                      setResetPinError(null);
                      setResetPinSuccess(false);
                      setNewPin('');
                      setConfirmPin('');
                      setIsResetPinModalVisible(true);
                    }}
                    disabled={!isOnline}
                    style={styles.actionBtn}
                  />
                </View>
              </View>
            </Section>

            {/* Danger Zone: Permanent Staff Removal */}
            {profile.role !== 'admin' && (
              <Section>
                <SectionHeader
                  title="Danger Zone"
                  subtitle="Permanent staff removal from directory"
                />
                <View style={styles.dangerCard}>
                  <View style={styles.dangerHeader}>
                    <AppIcon name="warning" size="sm" color={colors.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.dangerTitle}>
                        {profile.role === 'doctor' ? 'Delete Doctor Account' : 'Delete ASHA Account'}
                      </Text>
                      <Text style={styles.dangerSub}>
                        Permanently remove this staff profile and credentials from the system registry. This administrative action is logged in the audit trail.
                      </Text>
                    </View>
                  </View>

                  <AppButton
                    title={profile.role === 'doctor' ? 'Delete Doctor Account' : 'Delete ASHA Account'}
                    variant="outline"
                    size="md"
                    onPress={handleDeleteStaff}
                    isLoading={isUpdating}
                    style={styles.deleteButton}
                    textStyle={{ color: colors.danger }}
                  />
                </View>
              </Section>
            )}

            {/* Audit Log for this Staff */}
            <Section>
              <SectionHeader
                title="Account Audit History"
                subtitle="Tamper-evident log of administrative modifications"
              />
              {auditEvents.length > 0 ? (
                auditEvents.map((evt) => (
                  <View key={evt.id} style={styles.auditItem}>
                    <View style={styles.auditItemHeader}>
                      <Text style={styles.auditType}>{evt.eventType}</Text>
                      <Text style={styles.auditDate}>
                        {new Date(evt.createdAt).toLocaleString()}
                      </Text>
                    </View>
                    <Text style={styles.auditActor}>By Actor: {evt.actorId} ({evt.actorRole})</Text>
                  </View>
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyCardText}>No audit entries recorded for this profile</Text>
                </View>
              )}
            </Section>
          </>
        )}
      </ScreenContainer>

      {/* Facility Selection Modal */}
      <Modal
        visible={isFacilityModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsFacilityModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Reassign Healthcare Facility</Text>
              <TouchableOpacity onPress={() => setIsFacilityModalVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.modalSearchInput}
              value={facilitySearchQuery}
              onChangeText={setFacilitySearchQuery}
              placeholder="Search facility name, block, or district..."
              placeholderTextColor={colors.textMuted}
            />

            <FlatList
              data={availableFacilities.filter((f) =>
                f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase()) ||
                f.district.toLowerCase().includes(facilitySearchQuery.toLowerCase())
              )}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.facilityListItem}
                  onPress={() => handleAssignFacility(item.id)}
                >
                  <View>
                    <Text style={styles.facilityName}>{item.name}</Text>
                    <Text style={styles.facilityMeta}>
                      {item.type.toUpperCase()} · {item.block}, {item.district}
                    </Text>
                  </View>
                  <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Catchment Assignment Modal */}
      <Modal
        visible={isCatchmentModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsCatchmentModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Reassign ASHA Catchment</Text>
              <TouchableOpacity onPress={() => setIsCatchmentModalVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>Catchment Village / Locality *</Text>
            <TextInput
              style={styles.modalInput}
              value={newCatchmentVillage}
              onChangeText={setNewCatchmentVillage}
              placeholder="e.g. Kashele / Shivajinagar"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.modalLabel}>Block / Taluka (Optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={newCatchmentBlock}
              onChangeText={setNewCatchmentBlock}
              placeholder="e.g. Karjat, Raigad"
              placeholderTextColor={colors.textMuted}
            />

            <AppButton
              title="Save Catchment Assignment"
              variant="primary"
              size="md"
              onPress={handleAssignCatchment}
              isLoading={isUpdating}
              style={{ marginTop: spacing.md }}
            />
          </View>
        </View>
      </Modal>

      {/* Reset PIN Confirmation Modal */}
      <Modal
        visible={isResetPinModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsResetPinModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.resetPinModalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleGroup}>
                <AppIcon name="lock" size="sm" color={colors.primary} />
                <Text style={styles.modalTitleText}>{isPasswordTarget ? 'Reset Password' : 'Reset PIN'}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsResetPinModalVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="Close"
              >
                <AppIcon name="close" size="xs" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {resetPinSuccess ? (
              <View style={styles.successStateBox}>
                <AppIcon name="check" size="lg" color={colors.success} />
                <Text style={styles.successStateTitle}>
                  {isPasswordTarget ? 'Password Reset Successfully' : 'PIN Reset Successfully'}
                </Text>
                <Text style={styles.successStateSub}>
                  {isPasswordTarget
                    ? 'The new password is active. Previous sessions have been invalidated.'
                    : 'The new 6-digit PIN is active. Previous sessions have been invalidated.'}
                </Text>
              </View>
            ) : (
              <View>
                <View style={styles.targetBadge}>
                  <Text style={styles.targetBadgeName}>
                    {role === 'patient'
                      ? `${patient?.demographics.firstName} ${patient?.demographics.lastName}`
                      : profile?.name}
                  </Text>
                  <Text style={styles.targetBadgeId}>
                    {role === 'patient'
                      ? patient?.patientIdentifier || patient?.id
                      : profile?.staffIdentifier || profile?.id}
                  </Text>
                </View>

                {resetPinError && (
                  <View style={styles.modalErrorBanner}>
                    <AppIcon name="warning" size="xs" color={colors.danger} />
                    <Text style={styles.modalErrorText}>{resetPinError}</Text>
                  </View>
                )}

                {isPasswordTarget ? (
                  <>
                    <PasswordInput
                      label="New Password *"
                      value={newPin}
                      onChangeText={(t) => {
                        setNewPin(t);
                        if (resetPinError) setResetPinError(null);
                      }}
                      placeholder="Minimum 6 characters"
                      helperText="Must be at least 6 characters"
                    />
                    <PasswordInput
                      label="Confirm New Password *"
                      value={confirmPin}
                      onChangeText={(t) => {
                        setConfirmPin(t);
                        if (resetPinError) setResetPinError(null);
                      }}
                      placeholder="Re-enter new password"
                    />
                  </>
                ) : (
                  <>
                    <PinInput
                      label="New 6-Digit PIN *"
                      value={newPin}
                      onChangeText={(t) => {
                        setNewPin(t);
                        if (resetPinError) setResetPinError(null);
                      }}
                      helperText="Enter 6 numeric digits"
                    />
                    <PinInput
                      label="Confirm New 6-Digit PIN *"
                      value={confirmPin}
                      onChangeText={(t) => {
                        setConfirmPin(t);
                        if (resetPinError) setResetPinError(null);
                      }}
                      placeholder="Re-enter 6-digit PIN"
                    />
                  </>
                )}

                <View style={styles.modalBtnRow}>
                  <AppButton
                    title="Cancel"
                    variant="outline"
                    size="md"
                    onPress={() => setIsResetPinModalVisible(false)}
                    style={styles.modalBtn}
                  />
                  <AppButton
                    title={isPasswordTarget ? 'Reset Password' : 'Reset PIN'}
                    size="md"
                    onPress={handleResetPinSubmit}
                    isLoading={isResettingPin}
                    style={styles.modalBtn}
                  />
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  detailCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entityName: {
    ...typography.displayHeader,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  entityIdHighlight: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.md,
  },
  infoGrid: {
    gap: spacing.sm,
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  infoLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  infoValue: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  uuidText: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 10,
  },
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  linkTitle: {
    ...typography.captionBold,
    color: colors.textPrimary,
  },
  linkSub: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  securityNoticeCard: {
    backgroundColor: colors.infoBg,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  securityNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 4,
  },
  securityNoticeTitle: {
    ...typography.captionBold,
    color: colors.infoText,
    fontSize: 11,
  },
  securityNoticeBody: {
    ...typography.caption,
    color: colors.textSecondary,
    lineHeight: 16,
    fontSize: 11,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    minWidth: '45%',
  },
  deactivateBtn: {
    flex: 1,
    minWidth: '45%',
    borderColor: colors.danger,
  },
  auditItem: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  auditItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  auditType: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  auditDate: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 10,
  },
  auditActor: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  emptyCard: {
    padding: spacing.md,
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
  },
  emptyCardText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    maxHeight: '80%',
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.displayHeader,
    fontSize: 18,
    color: colors.textPrimary,
  },
  modalSearchInput: {
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    fontSize: 14,
    color: colors.textPrimary,
  },
  modalLabel: {
    ...typography.captionBold,
    color: colors.textPrimary,
    marginTop: spacing.sm,
    marginBottom: 4,
  },
  modalInput: {
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    fontSize: 14,
    color: colors.textPrimary,
  },
  facilityListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  facilityName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  facilityMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  dangerCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#fca5a5',
    ...layout.cardShadow,
  },
  dangerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  dangerTitle: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.danger,
  },
  dangerSub: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  deleteButton: {
    borderColor: colors.danger,
    marginTop: spacing.xs,
  },
  resetPinModalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  modalTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  modalTitleText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  targetBadge: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  targetBadgeName: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  targetBadgeId: {
    ...typography.caption,
    color: colors.primaryDark,
    marginTop: 2,
  },
  modalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    gap: 4,
  },
  modalErrorText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    flex: 1,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalBtn: {
    flex: 1,
  },
  successStateBox: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
  successStateTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginTop: spacing.sm,
  },
  successStateSub: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
});
