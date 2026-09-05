/**
 * Patient role tab navigator.
 * Aligned with Architecture Specification §3, §4, PRD.md §6, and App Layout & Icon System Specs.
 * Manages shared-household family member selection and unlinked account states cleanly.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { PatientTabParamList } from '../../types/navigation';
import { PatientHealthHomeScreen } from '../../features/patient/screens/PatientHealthHomeScreen';
import { ReferralTrackingScreen } from '../../features/referral/screens/ReferralTrackingScreen';
import { PatientRemindersScreen } from '../../features/patient/screens/PatientRemindersScreen';
import { AppProfileScreen } from '../../features/common/screens/AppProfileScreen';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { FacilityMatchScreen } from '../../features/facilities/screens/FacilityMatchScreen';
import { FacilityDetailScreen } from '../../features/facilities/screens/FacilityDetailScreen';
import { UnlinkedPatientScreen } from '../../features/patient/components/UnlinkedPatientScreen';
import { FamilyMemberSelector } from '../../features/patient/components/FamilyMemberSelector';
import { CareEpisodeDetailsScreen } from '../../features/patient/screens/CareEpisodeDetailsScreen';
import { accountPatientRepository, patientRepository } from '../../storage';
import { useSessionStore } from '../../core/sessionStore';
import { Patient } from '../../types/domain';
import { AppIcon } from '../../components/icons/AppIcon';
import { colors, typography } from '../theme';

export type PatientHealthStackParamList = {
  HealthHome: undefined;
  CareEpisodeDetails: {
    careEpisodeId: string;
    patient?: Patient;
    role?: 'patient' | 'asha' | 'doctor' | 'chemist';
  };
};

const HealthStack = createNativeStackNavigator<PatientHealthStackParamList>();
const Tab = createBottomTabNavigator<PatientTabParamList>();

function PatientCareJourneyTab({ navigation }: any) {
  const userId = useSessionStore((state) => state.userId);
  const activePatientId = useSessionStore((state) => state.activePatientId);
  const setActivePatientId = useSessionStore((state) => state.setActivePatientId);

  const [linkedPatients, setLinkedPatients] = useState<Patient[]>([]);
  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadFamilyRecords = useCallback(async () => {
    setIsLoading(true);
    try {
      let patients: Patient[] = [];
      if (userId) {
        patients = await accountPatientRepository.getPatientsByAccountId(userId);
      }

      if (patients.length === 0 && userId) {
        const direct = (await patientRepository.getById(userId)) || (await patientRepository.getByIdentifier(userId));
        if (direct) {
          patients = [direct];
        }
      }

      setLinkedPatients(patients);

      if (patients.length > 0) {
        const current = patients.find((p) => p.id === activePatientId) || patients[0];
        setActivePatient(current);
        if (activePatientId !== current.id) {
          setActivePatientId(current.id);
        }
      } else {
        setActivePatient(null);
        setActivePatientId(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [userId, activePatientId, setActivePatientId]);

  useEffect(() => {
    loadFamilyRecords();
  }, [loadFamilyRecords]);

  const handleSelectPatient = (p: Patient) => {
    setActivePatient(p);
    setActivePatientId(p.id);
  };

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!activePatient || linkedPatients.length === 0) {
    return <UnlinkedPatientScreen onLinkedFound={loadFamilyRecords} />;
  }

  return (
    <View style={styles.tabContainer}>
      <FamilyMemberSelector
        linkedPatients={linkedPatients}
        activePatient={activePatient}
        onSelectPatient={handleSelectPatient}
      />
      <PatientHealthHomeScreen
        patient={activePatient}
        onOpenFullDetails={(careEpisodeId) =>
          navigation.navigate('CareEpisodeDetails', {
            careEpisodeId,
            patient: activePatient,
            role: 'patient',
          })
        }
      />
    </View>
  );
}

function PatientCareJourneyStackNavigator() {
  return (
    <HealthStack.Navigator screenOptions={{ headerShown: false }}>
      <HealthStack.Screen name="HealthHome" component={PatientCareJourneyTab} />
      <HealthStack.Screen name="CareEpisodeDetails">
        {(props: any) => (
          <CareEpisodeDetailsScreen
            careEpisodeId={props.route.params.careEpisodeId}
            patient={props.route.params.patient}
            role="patient"
            onBack={() => props.navigation.goBack()}
          />
        )}
      </HealthStack.Screen>
    </HealthStack.Navigator>
  );
}

import { useResponsive } from '../responsive';
import { DesktopNavbar, NavItem } from '../../components/layout/DesktopNavbar';


const FacilityStack = createNativeStackNavigator();

function PatientFacilityStackNavigator() {
  return (
    <FacilityStack.Navigator screenOptions={{ headerShown: false }}>
      <FacilityStack.Screen name="FacilityList" component={FacilityMatchScreen} />
      <FacilityStack.Screen name="FacilityDetail" component={FacilityDetailScreen} />
    </FacilityStack.Navigator>
  );
}

export const PatientNavigator = () => {
  const { t } = useTranslation();
  const { isMobile } = useResponsive();

  const getNavItems = (navigation: any): NavItem[] => [
    {
      id: 'CareJourney',
      label: t('navigation.careJourney', { defaultValue: 'My Care' }),
      iconName: 'nav-care',
      onPress: () => navigation.navigate('CareJourney'),
    },
    {
      id: 'Referrals',
      label: t('navigation.referrals', { defaultValue: 'Referrals' }),
      iconName: 'nav-referrals',
      onPress: () => navigation.navigate('Referrals'),
    },
    {
      id: 'Reminders',
      label: t('navigation.reminders', { defaultValue: 'Reminders' }),
      iconName: 'nav-reminders',
      onPress: () => navigation.navigate('Reminders'),
    },
    {
      id: 'Profile',
      label: t('navigation.profile', { defaultValue: 'Profile' }),
      iconName: 'nav-profile',
      onPress: () => navigation.navigate('Profile'),
    },
  ];

  return (
    <Tab.Navigator
      screenOptions={({ navigation, route }) => ({
        headerShown: !isMobile,
        header: () => (
          <DesktopNavbar
            activeTabId={route.name}
            navItems={getNavItems(navigation)}
            onSelectTab={(tabId) => (navigation as any).navigate(tabId)}
          />
        ),
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarHideOnKeyboard: true,
        tabBarStyle: isMobile
          ? {
              backgroundColor: colors.surface,
              borderTopColor: colors.borderSubtle,
              height: 60,
              paddingBottom: 8,
              paddingTop: 6,
            }
          : {
              display: 'none',
              height: 0,
            },
        tabBarLabelStyle: {
          ...typography.caption,
          fontSize: 11,
          fontWeight: '600',
        },
      })}
    >
      <Tab.Screen
        name="CareJourney"
        component={PatientCareJourneyStackNavigator}
        options={({ route }) => {
          const routeName = getFocusedRouteNameFromRoute(route);
          const isWorkflow = routeName === 'CareEpisodeDetails';
          return {
            title: t('navigation.health', { defaultValue: 'Health' }),
            tabBarLabel: t('navigation.health', { defaultValue: 'Health' }),
            tabBarStyle: isWorkflow
              ? { display: 'none' }
              : isMobile
              ? {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderSubtle,
                  height: 60,
                  paddingBottom: 8,
                  paddingTop: 6,
                }
              : {
                  display: 'none',
                  height: 0,
                },
            tabBarIcon: ({ color, focused }) => (
              <AppIcon name="nav-care" size="md" color={color} focused={focused} />
            ),
          };
        }}
      />
      <Tab.Screen
        name="Facilities"
        component={PatientFacilityStackNavigator}
        options={({ route }) => {
          const routeName = getFocusedRouteNameFromRoute(route);
          const isDetail = routeName === 'FacilityDetail';
          return {
            title: t('navigation.facilities', { defaultValue: 'Hospitals' }),
            tabBarLabel: t('navigation.facilities', { defaultValue: 'Hospitals' }),
            tabBarIcon: ({ color, focused }) => (
              <AppIcon name="medical" size="md" color={color} focused={focused} />
            ),
            tabBarStyle: isDetail
              ? { display: 'none' }
              : isMobile
              ? {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderSubtle,
                  height: 60,
                  paddingBottom: 8,
                  paddingTop: 6,
                }
              : {
                  display: 'none',
                  height: 0,
                },
          };
        }}
      />

      <Tab.Screen
        name="Referrals"
        component={ReferralTrackingScreen}
        options={{
          title: t('navigation.referrals', { defaultValue: 'Referrals' }),
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-referrals" size="md" color={color} focused={focused} />
          ),
        }}
      />
      <Tab.Screen
        name="Reminders"
        component={PatientRemindersScreen}
        options={{
          title: t('navigation.reminders', { defaultValue: 'Reminders' }),
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-reminders" size="md" color={color} focused={focused} />
          ),
        }}
      />
      <Tab.Screen
        name="Profile"
        component={AppProfileScreen}
        options={{
          title: t('navigation.profile', { defaultValue: 'Profile' }),
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-profile" size="md" color={color} focused={focused} />
          ),
        }}
      />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  tabContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
});
