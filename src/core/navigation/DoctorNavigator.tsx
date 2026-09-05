/**
 * Doctor role tab navigator with integrated Consultation Queue, Clinical Workspace, and Referral Tracking.
 * Aligned with Architecture.md §2, §12, PRD.md §10, §11, and Doctor Workflow Standards.
 */

import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { DoctorTabParamList } from '../../types/navigation';
import { Patient, Referral } from '../../types/domain';
import { DoctorReferralQueueScreen } from '../../features/referral/screens/DoctorReferralQueueScreen';
import { DoctorReferralDetailScreen } from '../../features/referral/screens/DoctorReferralDetailScreen';
import { DoctorConsultationWorkspaceScreen } from '../../features/doctor/screens/DoctorConsultationWorkspaceScreen';
import { WritePrescriptionScreen } from '../../features/prescription/screens/WritePrescriptionScreen';
import { TeleconsultationScreen } from '../../features/consultation/screens/TeleconsultationScreen';
import { ReferralTrackingScreen } from '../../features/referral/screens/ReferralTrackingScreen';
import { AppProfileScreen } from '../../features/common/screens/AppProfileScreen';
import { FacilityMatchScreen, FacilityMatchScreenParams } from '../../features/facilities/screens/FacilityMatchScreen';
import { FacilityDetailScreen, FacilityDetailScreenParams } from '../../features/facilities/screens/FacilityDetailScreen';
import { CareEpisodeDetailsScreen } from '../../features/patient/screens/CareEpisodeDetailsScreen';
import { AppIcon } from '../../components/icons/AppIcon';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { useResponsive } from '../responsive';
import { DesktopNavbar, NavItem } from '../../components/layout/DesktopNavbar';

export type DoctorStackParamList = {
  DoctorQueue: undefined;
  ReferralDetail: { referralId: string };
  CareEpisodeDetails: {
    careEpisodeId: string;
    patient?: Patient;
    role?: 'patient' | 'asha' | 'doctor' | 'chemist';
  };
  ConsultationWorkspace: { referral?: Referral; patient: Patient; careEpisodeId?: string };
  WriteRxDetail: { patient: Patient };
  TeleconsultDetail: { patient: Patient; referral?: Referral };
  FacilityMatch: FacilityMatchScreenParams;
  FacilityDetail: FacilityDetailScreenParams;
};

export type DoctorReferralTrackingStackParamList = {
  ReferralTrackingList: { initialTab?: 'active' | 'follow_up' | 'completed' | 'all' } | undefined;
  ReferralDetail: { referralId: string };
  CareEpisodeDetails: {
    careEpisodeId: string;
    patient?: Patient;
    role?: 'patient' | 'asha' | 'doctor' | 'chemist';
  };
  ConsultationWorkspace: { referral?: Referral; patient: Patient; careEpisodeId?: string };
  WriteRxDetail: { patient: Patient };
  TeleconsultDetail: { patient: Patient; referral?: Referral };
  FacilityMatch: FacilityMatchScreenParams;
  FacilityDetail: FacilityDetailScreenParams;
};

import { DiagnosticOrder } from '../../types/domain';
import { DoctorTestsAndReportsScreen } from '../../features/diagnostics/screens/DoctorTestsAndReportsScreen';
import { DiagnosticOrderDetailScreen } from '../../features/diagnostics/screens/DiagnosticOrderDetailScreen';

export type DoctorDiagnosticStackParamList = {
  DoctorTestsList: undefined;
  DiagnosticOrderDetail: { order: DiagnosticOrder; patient?: Patient };
};

const Stack = createNativeStackNavigator<DoctorStackParamList>();
const TrackingStack = createNativeStackNavigator<DoctorReferralTrackingStackParamList>();
const DiagnosticStack = createNativeStackNavigator<DoctorDiagnosticStackParamList>();
const Tab = createBottomTabNavigator<DoctorTabParamList>();

function DoctorDiagnosticStackNavigator() {
  return (
    <DiagnosticStack.Navigator screenOptions={{ headerShown: false }}>
      <DiagnosticStack.Screen name="DoctorTestsList">
        {(props: any) => (
          <DoctorTestsAndReportsScreen
            onSelectOrder={(order, patient) =>
              props.navigation.navigate('DiagnosticOrderDetail', { order, patient })
            }
          />
        )}
      </DiagnosticStack.Screen>
      <DiagnosticStack.Screen name="DiagnosticOrderDetail">
        {(props: NativeStackScreenProps<DoctorDiagnosticStackParamList, 'DiagnosticOrderDetail'>) => (
          <DiagnosticOrderDetailScreen
            order={props.route.params.order}
            patient={props.route.params.patient}
            onBack={() => props.navigation.goBack()}
          />
        )}
      </DiagnosticStack.Screen>
    </DiagnosticStack.Navigator>
  );
}

function DoctorConsultStackNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DoctorQueue">
        {(props: any) => (
          <DoctorReferralQueueScreen
            onSelectReferral={(referral) =>
              props.navigation.navigate('ReferralDetail', { referralId: referral.id })
            }
            onDirectIntake={(patient) =>
              props.navigation.navigate('ConsultationWorkspace', { patient })
            }
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="ReferralDetail">
        {(props: NativeStackScreenProps<DoctorStackParamList, 'ReferralDetail'>) => (
          <DoctorReferralDetailScreen
            referralId={props.route.params.referralId}
            onBack={() => props.navigation.goBack()}
            onNavigateToConsultation={(referral, patient) =>
              props.navigation.navigate('ConsultationWorkspace', { referral, patient })
            }
            onNavigateToTeleconsultation={(patient, referral) =>
              props.navigation.navigate('TeleconsultDetail', { patient, referral })
            }
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="ConsultationWorkspace">
        {(props: NativeStackScreenProps<DoctorStackParamList, 'ConsultationWorkspace'>) => (
          <DoctorConsultationWorkspaceScreen
            referral={props.route.params.referral}
            patient={props.route.params.patient}
            careEpisodeId={props.route.params.careEpisodeId}
            onNavigateToTeleconsultation={(patient, referral) =>
              props.navigation.navigate('TeleconsultDetail', { patient, referral })
            }
            onBack={() => props.navigation.goBack()}
            onConsultationCompleted={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="WriteRxDetail">
        {(props: NativeStackScreenProps<DoctorStackParamList, 'WriteRxDetail'>) => (
          <WritePrescriptionScreen
            patient={props.route.params.patient}
            onSaved={() => props.navigation.goBack()}
            onCancel={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="TeleconsultDetail">
        {(props: NativeStackScreenProps<DoctorStackParamList, 'TeleconsultDetail'>) => (
          <TeleconsultationScreen
            patient={props.route.params.patient}
            referral={props.route.params.referral}
            onNavigateToWorkspace={(patient, referral) => {
              if (referral) {
                props.navigation.navigate('ConsultationWorkspace', { referral, patient });
              } else {
                props.navigation.goBack();
              }
            }}
            onNavigateToWriteRx={(patient) =>
              props.navigation.navigate('WriteRxDetail', { patient })
            }
            onBack={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="FacilityMatch" component={FacilityMatchScreen} />
      <Stack.Screen name="FacilityDetail" component={FacilityDetailScreen} />
      <Stack.Screen name="CareEpisodeDetails">
        {(props: NativeStackScreenProps<DoctorStackParamList, 'CareEpisodeDetails'>) => (
          <CareEpisodeDetailsScreen
            careEpisodeId={props.route.params.careEpisodeId}
            patient={props.route.params.patient}
            role="doctor"
            onBack={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>
    </Stack.Navigator>
  );
}

function DoctorReferralTrackingStackNavigator() {
  return (
    <TrackingStack.Navigator screenOptions={{ headerShown: false }}>
      <TrackingStack.Screen name="ReferralTrackingList">
        {(props: any) => (
          <ReferralTrackingScreen
            initialTab={props.route?.params?.initialTab}
            onSelectReferral={(referralId) =>
              props.navigation.navigate('ReferralDetail', { referralId })
            }
            onNavigateToConsultation={(referral, patient) =>
              props.navigation.navigate('ConsultationWorkspace', { referral, patient })
            }
          />
        )}
      </TrackingStack.Screen>

      <TrackingStack.Screen name="ReferralDetail">
        {(props: NativeStackScreenProps<DoctorReferralTrackingStackParamList, 'ReferralDetail'>) => (
          <DoctorReferralDetailScreen
            referralId={props.route.params.referralId}
            onBack={() => props.navigation.goBack()}
            onNavigateToConsultation={(referral, patient) =>
              props.navigation.navigate('ConsultationWorkspace', { referral, patient })
            }
            onNavigateToTeleconsultation={(patient, referral) =>
              props.navigation.navigate('TeleconsultDetail', { patient, referral })
            }
          />
        )}
      </TrackingStack.Screen>

      <TrackingStack.Screen name="ConsultationWorkspace">
        {(props: NativeStackScreenProps<DoctorReferralTrackingStackParamList, 'ConsultationWorkspace'>) => (
          <DoctorConsultationWorkspaceScreen
            referral={props.route.params.referral}
            patient={props.route.params.patient}
            onNavigateToTeleconsultation={(patient, referral) =>
              props.navigation.navigate('TeleconsultDetail', { patient, referral })
            }
            onBack={() => props.navigation.goBack()}
            onConsultationCompleted={() => props.navigation.goBack()}
          />
        )}
      </TrackingStack.Screen>

      <TrackingStack.Screen name="WriteRxDetail">
        {(props: NativeStackScreenProps<DoctorReferralTrackingStackParamList, 'WriteRxDetail'>) => (
          <WritePrescriptionScreen
            patient={props.route.params.patient}
            onSaved={() => props.navigation.goBack()}
            onCancel={() => props.navigation.goBack()}
          />
        )}
      </TrackingStack.Screen>

      <TrackingStack.Screen name="TeleconsultDetail">
        {(props: NativeStackScreenProps<DoctorReferralTrackingStackParamList, 'TeleconsultDetail'>) => (
          <TeleconsultationScreen
            patient={props.route.params.patient}
            referral={props.route.params.referral}
            onNavigateToWorkspace={(patient, referral) => {
              if (referral) {
                props.navigation.navigate('ConsultationWorkspace', { referral, patient });
              } else {
                props.navigation.goBack();
              }
            }}
            onNavigateToWriteRx={(patient) =>
              props.navigation.navigate('WriteRxDetail', { patient })
            }
            onBack={() => props.navigation.goBack()}
          />
        )}
      </TrackingStack.Screen>

      <TrackingStack.Screen name="FacilityMatch" component={FacilityMatchScreen} />
      <TrackingStack.Screen name="FacilityDetail" component={FacilityDetailScreen} />
      <TrackingStack.Screen name="CareEpisodeDetails">
        {(props: NativeStackScreenProps<DoctorReferralTrackingStackParamList, 'CareEpisodeDetails'>) => (
          <CareEpisodeDetailsScreen
            careEpisodeId={props.route.params.careEpisodeId}
            patient={props.route.params.patient}
            role="doctor"
            onBack={() => props.navigation.goBack()}
          />
        )}
      </TrackingStack.Screen>
    </TrackingStack.Navigator>
  );
}

export const DoctorNavigator = () => {
  const { t } = useTranslation();
  const { isMobile } = useResponsive();

  const getNavItems = (navigation: any): NavItem[] => [
    {
      id: 'ConsultQueue',
      label: t('navigation.consultQueue', { defaultValue: 'Queue' }),
      iconName: 'nav-queue',
      onPress: () => navigation.navigate('ConsultQueue'),
    },
    {
      id: 'ReferralTracking',
      label: t('navigation.referralTracking', { defaultValue: 'Referrals' }),
      iconName: 'nav-referrals',
      onPress: () => navigation.navigate('ReferralTracking'),
    },
    {
      id: 'DiagnosticTests',
      label: t('navigation.diagnosticTests', { defaultValue: 'Tests' }),
      iconName: 'medical',
      onPress: () => navigation.navigate('DiagnosticTests'),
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
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarHideOnKeyboard: true,
        tabBarStyle: isMobile
          ? {
              backgroundColor: colors.surface,
              borderTopColor: colors.borderSubtle,
              borderTopWidth: 1.5,
              minHeight: 64,
              paddingBottom: 10,
              paddingTop: 8,
            }
          : {
              display: 'none',
              height: 0,
            },
        tabBarLabelStyle: {
          ...typography.caption,
          fontSize: 12,
          fontWeight: '700',
        },
      })}
    >
      <Tab.Screen
        name="ConsultQueue"
        component={DoctorConsultStackNavigator}
        options={({ route }) => {
          const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'DoctorQueue';
          const isWorkflow = focusedRoute !== 'DoctorQueue';
          return {
            title: t('navigation.consultQueue', { defaultValue: 'Referral Worklist' }),
            tabBarStyle: isWorkflow
              ? { display: 'none', height: 0 }
              : isMobile
              ? {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderSubtle,
                  borderTopWidth: 1.5,
                  minHeight: 64,
                  paddingBottom: 10,
                  paddingTop: 8,
                }
              : { display: 'none', height: 0 },
            tabBarIcon: ({ color, focused }) => (
              <AppIcon name="nav-queue" size="md" color={color} focused={focused} />
            ),
          };
        }}
      />
      <Tab.Screen
        name="ReferralTracking"
        component={DoctorReferralTrackingStackNavigator}
        options={({ route }) => {
          const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'ReferralTrackingList';
          const isWorkflow = focusedRoute !== 'ReferralTrackingList';
          return {
            title: t('navigation.referrals', { defaultValue: 'Referrals' }),
            tabBarStyle: isWorkflow
              ? { display: 'none', height: 0 }
              : isMobile
              ? {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderSubtle,
                  borderTopWidth: 1.5,
                  minHeight: 64,
                  paddingBottom: 10,
                  paddingTop: 8,
                }
              : { display: 'none', height: 0 },
            tabBarIcon: ({ color, focused }) => (
              <AppIcon name="nav-referrals" size="md" color={color} focused={focused} />
            ),
          };
        }}
      />
      <Tab.Screen
        name="DiagnosticTests"
        component={DoctorDiagnosticStackNavigator}
        options={({ route }) => {
          const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'DoctorTestsList';
          const isWorkflow = focusedRoute !== 'DoctorTestsList';
          return {
            title: t('navigation.diagnosticTests', { defaultValue: 'Tests' }),
            tabBarStyle: isWorkflow
              ? { display: 'none', height: 0 }
              : isMobile
              ? {
                  backgroundColor: colors.surface,
                  borderTopColor: colors.borderSubtle,
                  borderTopWidth: 1.5,
                  minHeight: 64,
                  paddingBottom: 10,
                  paddingTop: 8,
                }
              : { display: 'none', height: 0 },
            tabBarIcon: ({ color, focused }) => (
              <AppIcon name="medical" size="md" color={color} focused={focused} />
            ),
          };
        }}
      />
      <Tab.Screen
        name="Profile"
        component={AppProfileScreen}
        options={{
          title: t('navigation.profile', { defaultValue: 'Profile' }),
          tabBarStyle: isMobile
            ? {
                backgroundColor: colors.surface,
                borderTopColor: colors.borderSubtle,
                borderTopWidth: 1.5,
                minHeight: 64,
                paddingBottom: 10,
                paddingTop: 8,
              }
            : { display: 'none', height: 0 },
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-profile" size="md" color={color} focused={focused} />
          ),
        }}
      />
    </Tab.Navigator>
  );
};
