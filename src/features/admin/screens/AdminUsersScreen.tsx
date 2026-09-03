/**
 * Central User Management Screen for Administrators.
 * Unified directory across Patients, ASHA Workers, Doctors, and Administrators with live search and role filtering.
 * Aligned with Architecture.md §3, §7, and Admin User Management Specs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  TextInput,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { profileRepository } from '../../../storage/repositories/profileRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { UserRole } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'AdminUsers'>;
type FilterTab = 'all' | 'patient' | 'asha' | 'doctor' | 'chemist' | 'admin';

interface UnifiedUserListItem {
  id: string;
  role: UserRole;
  name: string;
  displayId: string;
  secondaryText: string;
  status: 'active' | 'suspended' | 'deactivated';
  contactText: string;
}

export const AdminUsersScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();

  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [userList, setUserList] = useState<UnifiedUserListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const [profiles, patients] = await Promise.all([
        profileRepository.getAllProfiles(),
        patientRepository.getAll(),
      ]);

      const items: UnifiedUserListItem[] = [];

      // 1. Map Profiles (Staff & Admins)
      for (const prof of profiles) {
        items.push({
          id: prof.id,
          role: prof.role,
          name: prof.name,
          displayId: prof.staffIdentifier || `STAFF-${prof.id.slice(0, 6)}`,
          secondaryText: prof.role === 'doctor'
            ? `${prof.specialization || 'Medical Officer'} · ${prof.facilityId || 'Facility Assigned'}`
            : prof.role === 'asha'
            ? `Catchment: ${prof.assignedCatchment || prof.assignedBlock || 'Field Area'}`
            : prof.role === 'chemist'
            ? `Pharmacy: ${prof.facilityId || 'Assigned Facility'}`
            : 'System Administration Scope',
          status: prof.status || 'active',
          contactText: prof.email || prof.phone || 'No direct contact',
        });
      }

      // 2. Map Patients
      for (const pat of patients) {
        items.push({
          id: pat.id,
          role: 'patient',
          name: `${pat.demographics.firstName} ${pat.demographics.lastName}`,
          displayId: pat.patientIdentifier || `PAT-${pat.id.slice(0, 6)}`,
          secondaryText: `${pat.demographics.age}y, ${pat.demographics.gender} · ${pat.demographics.village}`,
          status: 'active',
          contactText: pat.demographics.contactNumber || 'No phone registered',
        });
      }

      setUserList(items);
    } catch (err) {
      logger.error('AdminUsersScreen', 'Failed to load user list', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
    const unsubscribe = navigation.addListener('focus', () => {
      loadUsers();
    });
    return unsubscribe;
  }, [loadUsers, navigation]);

  // Filter and Search Logic
  const filteredUsers = userList.filter((item) => {
    // 1. Role Filter
    if (activeFilter !== 'all' && item.role !== activeFilter) {
      return false;
    }

    // 2. Search Query Filter
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const matchName = item.name.toLowerCase().includes(q);
      const matchId = item.displayId.toLowerCase().includes(q);
      const matchContact = item.contactText.toLowerCase().includes(q);
      const matchSec = item.secondaryText.toLowerCase().includes(q);
      return matchName || matchId || matchContact || matchSec;
    }

    return true;
  });

  return (
    <AppShell>
      <AppHeader
        title="User & Identity Directory"
        subtitle={`${filteredUsers.length} total registered records`}
        onBack={() => navigation.goBack()}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadUsers}>
        {/* Search Bar */}
        <View style={styles.searchBarContainer}>
          <AppIcon name="search" size="xs" color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by name, Patient/Staff ID, phone, or email..."
            placeholderTextColor={colors.textMuted}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <AppIcon name="close" size="xs" color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Role Filter Tabs */}
        <View style={styles.tabsContainer}>
          {(['all', 'patient', 'asha', 'doctor', 'chemist', 'admin'] as FilterTab[]).map((tab) => {
            const isSelected = activeFilter === tab;
            const tabLabels: Record<FilterTab, string> = {
              all: 'All',
              patient: 'Patients',
              asha: 'ASHA',
              doctor: 'Doctors',
              chemist: 'Chemists',
              admin: 'Admins',
            };
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabButton, isSelected && styles.tabButtonActive]}
                onPress={() => setActiveFilter(tab)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text style={[styles.tabButtonText, isSelected && styles.tabButtonTextActive]}>
                  {tabLabels[tab]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* User List */}
        <FlatList
          data={filteredUsers}
          keyExtractor={(item) => item.id}
          scrollEnabled={false}
          renderItem={({ item }) => {
            const roleBadgeVariants: Record<UserRole, 'neutral' | 'success' | 'warning' | 'error' | 'info'> = {
              doctor: 'info',
              asha: 'success',
              patient: 'neutral',
              chemist: 'success',
              admin: 'warning',
            };

            const statusBadgeVariants: Record<string, 'success' | 'warning' | 'error'> = {
              active: 'success',
              suspended: 'warning',
              deactivated: 'error',
            };

            return (
              <TouchableOpacity
                style={styles.userCard}
                onPress={() => navigation.navigate('UserDetails', { userId: item.id, role: item.role })}
                activeOpacity={0.7}
              >
                <View style={styles.userCardLeft}>
                  <View style={styles.userAvatarCircle}>
                    <AppIcon
                      name={
                        item.role === 'doctor'
                          ? 'hospital'
                          : item.role === 'asha'
                          ? 'users'
                          : item.role === 'admin'
                          ? 'shield'
                          : 'user'
                      }
                      size="sm"
                      color={colors.primaryDark}
                    />
                  </View>
                  <View style={styles.userInfo}>
                    <View style={styles.userNameRow}>
                      <Text style={styles.userNameText}>{item.name}</Text>
                      <StatusBadge
                        label={item.role.toUpperCase()}
                        variant={roleBadgeVariants[item.role]}
                        size="sm"
                      />
                    </View>

                    <Text style={styles.userIdText}>ID: {item.displayId}</Text>
                    <Text style={styles.userSecondaryText}>{item.secondaryText}</Text>
                    <Text style={styles.userContactText}>{item.contactText}</Text>
                  </View>
                </View>

                <View style={styles.userCardRight}>
                  {item.role !== 'patient' && (
                    <StatusBadge
                      label={item.status.toUpperCase()}
                      variant={statusBadgeVariants[item.status] || 'success'}
                      size="sm"
                    />
                  )}
                  <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyStateContainer}>
              <AppIcon name="users" size="lg" color={colors.textMuted} />
              <Text style={styles.emptyStateTitle}>No records found</Text>
              <Text style={styles.emptyStateSub}>
                {searchQuery
                  ? `No matching user or identity for "${searchQuery}"`
                  : 'No records registered in this category yet.'}
              </Text>
            </View>
          }
        />
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  searchInput: {
    flex: 1,
    height: 40,
    fontSize: 14,
    color: colors.textPrimary,
  },
  tabsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  tabButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  tabButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  tabButtonText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  tabButtonTextActive: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  userCardLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    flex: 1,
  },
  userAvatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  userInfo: {
    flex: 1,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  userNameText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  userIdText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    marginTop: 2,
  },
  userSecondaryText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  userContactText: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  userCardRight: {
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginLeft: spacing.sm,
  },
  emptyStateContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
  },
  emptyStateTitle: {
    ...typography.displayHeader,
    fontSize: 16,
    color: colors.textPrimary,
    marginTop: spacing.md,
  },
  emptyStateSub: {
    ...typography.caption,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xl,
  },
});
