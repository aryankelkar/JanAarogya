/**
 * ASHA role tab navigator with integrated patient registry, care journey, and referral creation stacks.
 * Aligned with Architecture.md §2, §12, PRD.md §9, §10, and ASHA Field UX Standards.
 */

import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { AshaTabParamList } from '../../types/navigation';
import { Patient } from '../../types/domain';
import { PatientListScreen } from '../../features/patient/screens/PatientListScreen';
import { RegisterPatientScreen } from '../../features/patient/screens/RegisterPatientScreen';
import { CareJourneyScreen } from '../../features/patient/screens/CareJourneyScreen';
import { RecordVitalsScreen } from '../../features/patient/screens/RecordVitalsScreen';
import { VisitAssessmentResultScreen } from '../../features/patient/screens/VisitAssessmentResultScreen';
import { CreateReferralScreen } from '../../features/referral/screens/CreateReferralScreen';
import { CareEpisodeDetailsScreen } from '../../features/patient/screens/CareEpisodeDetailsScreen';
import { CareGapsWorklistScreen } from '../../features/careGaps/screens/CareGapsWorklistScreen';
import { AppProfileScreen } from '../../features/common/screens/AppProfileScreen';
import { FacilityMatchScreen, FacilityMatchScreenParams } from '../../features/facilities/screens/FacilityMatchScreen';
import { FacilityDetailScreen, FacilityDetailScreenParams } from '../../features/facilities/screens/FacilityDetailScreen';
import { AshaDailyWorklistScreen } from '../../features/asha/screens/AshaDailyWorklistScreen';
import { AppIcon } from '../../components/icons/AppIcon';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { useResponsive } from '../responsive';
import { DesktopNavbar, NavItem } from '../../components/layout/DesktopNavbar';

import { CheckingReason } from '../../features/patient/config/visitFocusConfig';

export type AshaPatientStackParamList = {
  PatientRegistry: undefined;
  CareJourneyDetail: { patient: Patient };
  CareEpisodeDetails: {
    careEpisodeId: string;
    patient?: Patient;
    role?: 'patient' | 'asha' | 'doctor' | 'chemist';
  };
  RecordVitalsDetail: {
    patient: Patient;
    initialFocus?: CheckingReason;
    targetTaskId?: string;
    targetFollowupId?: string;
  };
  VisitAssessmentResult: {
    encounterId: string;
    patient: Patient;
    careEpisodeId?: string;
    visitFocus?: CheckingReason;
    createdCareNeedId?: string;
  };
  CreateReferralDetail: {
    patient: Patient;
    initialFacilityId?: string;
    initialFacilityName?: string;
    careNeedId?: string;
    encounterId?: string;
    careEpisodeId?: string;
    visitFocus?: string;
  };
  DailyWorklist: undefined;
  FacilityMatch: FacilityMatchScreenParams;
  FacilityDetail: FacilityDetailScreenParams;
};

const Stack = createNativeStackNavigator<AshaPatientStackParamList>();
const Tab = createBottomTabNavigator<AshaTabParamList>();

function AshaPatientStackNavigator({ navigation }: any) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="PatientRegistry">
        {(props: any) => (
          <PatientListScreen
            onSelectPatient={(patient) =>
              props.navigation.navigate('CareJourneyDetail', { patient })
            }
            onNavigateToRegister={() => navigation.navigate('RegisterPatient')}
            onNavigateToWorklist={() => props.navigation.navigate('DailyWorklist')}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="CareJourneyDetail">
        {(props: NativeStackScreenProps<AshaPatientStackParamList, 'CareJourneyDetail'>) => (
          <CareJourneyScreen
            patient={props.route.params.patient}
            onNavigateToRecordVitals={(patient) =>
              props.navigation.navigate('RecordVitalsDetail', { patient })
            }
            onNavigateToCreateReferral={(patient) =>
              props.navigation.navigate('CreateReferralDetail', { patient })
            }
            onOpenFullDetails={(careEpisodeId) =>
              props.navigation.navigate('CareEpisodeDetails', {
                careEpisodeId,
                patient: props.route.params.patient,
                role: 'asha',
              })
            }
            onBack={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="CareEpisodeDetails">
        {(props: NativeStackScreenProps<AshaPatientStackParamList, 'CareEpisodeDetails'>) => (
          <CareEpisodeDetailsScreen
            careEpisodeId={props.route.params.careEpisodeId}
            patient={props.route.params.patient}
            role="asha"
            onBack={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="RecordVitalsDetail">
        {(props: NativeStackScreenProps<AshaPatientStackParamList, 'RecordVitalsDetail'>) => (
          <RecordVitalsScreen
            patient={props.route.params.patient}
            initialFocus={props.route.params.initialFocus}
            targetTaskId={props.route.params.targetTaskId}
            targetFollowupId={props.route.params.targetFollowupId}
            onSaved={() => props.navigation.goBack()}
            onNavigateToResult={(encounterId, careEpisodeId, createdCareNeedId, visitFocus) =>
              props.navigation.replace('VisitAssessmentResult', {
                encounterId,
                patient: props.route.params.patient,
                careEpisodeId,
                visitFocus,
                createdCareNeedId,
              })
            }
            onCancel={() => props.navigation.goBack()}
            onNavigateToCreateReferral={(patient, careNeedId, encounterId, careEpisodeId, visitFocus) =>
              props.navigation.navigate('CreateReferralDetail', {
                patient,
                careNeedId,
                encounterId,
                careEpisodeId,
                visitFocus,
              })
            }
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="VisitAssessmentResult">
        {(props: NativeStackScreenProps<AshaPatientStackParamList, 'VisitAssessmentResult'>) => (
          <VisitAssessmentResultScreen
            patient={props.route.params.patient}
            encounterId={props.route.params.encounterId}
            careEpisodeId={props.route.params.careEpisodeId}
            visitFocus={props.route.params.visitFocus}
            createdCareNeedId={props.route.params.createdCareNeedId}
            onDone={() => props.navigation.goBack()}
            onNavigateToCreateReferral={(patient, careNeedId, encounterId, careEpisodeId, visitFocus) =>
              props.navigation.navigate('CreateReferralDetail', {
                patient,
                careNeedId,
                encounterId,
                careEpisodeId,
                visitFocus,
              })
            }
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="CreateReferralDetail">
        {(props: NativeStackScreenProps<AshaPatientStackParamList, 'CreateReferralDetail'>) => (
          <CreateReferralScreen
            patient={props.route.params.patient}
            initialFacilityId={props.route.params.initialFacilityId}
            initialFacilityName={props.route.params.initialFacilityName}
            careNeedId={props.route.params.careNeedId}
            encounterId={props.route.params.encounterId}
            careEpisodeId={props.route.params.careEpisodeId}
            visitFocus={props.route.params.visitFocus}
            onCreated={() => props.navigation.goBack()}
            onCancel={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="DailyWorklist">
        {(props: any) => (
          <AshaDailyWorklistScreen
            onNavigateToRecordVisit={(patient, initialFocus, targetTaskId) =>
              props.navigation.navigate('RecordVitalsDetail', { patient, initialFocus: initialFocus as any, targetTaskId })
            }
            onNavigateToPatientDetails={(patient) =>
              props.navigation.navigate('CareJourneyDetail', { patient })
            }
            onBack={() => props.navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="FacilityMatch" component={FacilityMatchScreen} />
      <Stack.Screen name="FacilityDetail" component={FacilityDetailScreen} />
    </Stack.Navigator>
  );
}

export const AshaNavigator = () => {
  const { t } = useTranslation();
  const { isMobile } = useResponsive();

  const getNavItems = (navigation: any): NavItem[] => [
    {
      id: 'PatientsList',
      label: t('navigation.patientsTab', { defaultValue: 'Patients' }),
      iconName: 'nav-patients',
      onPress: () => navigation.navigate('PatientsList'),
    },
    {
      id: 'RegisterPatient',
      label: t('navigation.registerTab', { defaultValue: 'Register' }),
      iconName: 'nav-register',
      onPress: () => navigation.navigate('RegisterPatient'),
    },
    {
      id: 'CareGaps',
      label: t('navigation.careGapsTab', { defaultValue: 'Care Gaps' }),
      iconName: 'nav-gaps',
      onPress: () => navigation.navigate('CareGaps'),
    },
    {
      id: 'Profile',
      label: t('navigation.profileTab', { defaultValue: 'Profile' }),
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
        name="PatientsList"
        component={AshaPatientStackNavigator}
        options={({ route }) => {
          const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'PatientRegistry';
          const isWorkflow =
            focusedRoute === 'RecordVitalsDetail' ||
            focusedRoute === 'CreateReferralDetail' ||
            focusedRoute === 'VisitAssessmentResult' ||
            focusedRoute === 'CareEpisodeDetails';
          return {
            title: t('navigation.patientsTab', { defaultValue: 'Patients' }),
            tabBarStyle: (isMobile && !isWorkflow)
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
              <AppIcon name="nav-patients" size="md" color={color} focused={focused} />
            ),
          };
        }}
      />
      <Tab.Screen
        name="RegisterPatient"
        options={{
          title: t('navigation.registerTab', { defaultValue: 'Register' }),
          tabBarStyle: { display: 'none', height: 0 },
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-register" size="md" color={color} focused={focused} />
          ),
        }}
      >
        {({ navigation }: any) => (
          <RegisterPatientScreen
            onPatientRegistered={() => {
              navigation.navigate('PatientsList');
            }}
            onNavigateToProfile={(patient: Patient) => {
              navigation.navigate('PatientsList', {
                screen: 'CareJourneyDetail',
                params: { patient },
              });
            }}
            onCancel={() => {
              navigation.navigate('PatientsList');
            }}
          />
        )}
      </Tab.Screen>
      <Tab.Screen
        name="CareGaps"
        options={{
          title: t('navigation.careGapsTab', { defaultValue: 'Care Gaps' }),
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-gaps" size="md" color={color} focused={focused} />
          ),
        }}
      >
        {({ navigation }: any) => (
          <CareGapsWorklistScreen
            onSelectPatientForJourney={(patient) => {
              navigation.navigate('PatientsList', {
                screen: 'CareJourneyDetail',
                params: { patient },
              });
            }}
            onSelectPatientForVisit={(patient) => {
              navigation.navigate('PatientsList', {
                screen: 'RecordVitalsDetail',
                params: { patient },
              });
            }}
            onSelectPatientForReferral={(patient) => {
              navigation.navigate('PatientsList', {
                screen: 'CreateReferralDetail',
                params: { patient },
              });
            }}
            onNavigateToPatients={() => {
              navigation.navigate('PatientsList');
            }}
          />
        )}
      </Tab.Screen>
      <Tab.Screen
        name="Profile"
        component={AppProfileScreen}
        options={{
          title: t('navigation.profileTab', { defaultValue: 'Profile' }),
          tabBarIcon: ({ color, focused }) => (
            <AppIcon name="nav-profile" size="md" color={color} focused={focused} />
          ),
        }}
      />
    </Tab.Navigator>
  );
};
