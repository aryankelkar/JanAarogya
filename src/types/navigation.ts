/**
 * Navigation type definitions for React Navigation.
 * Aligned with Architecture.md §2 and §12.
 */

import { UserRole } from './domain';

export type RootStackParamList = {
  RoleSelect: undefined;
  PatientFlow: undefined;
  AshaFlow: undefined;
  DoctorFlow: undefined;
  AdminFlow: undefined;
};

export type PatientTabParamList = {
  CareJourney: undefined;
  Referrals: undefined;
  Reminders: undefined;
  Profile: undefined;
};

export type AshaTabParamList = {
  PatientsList: undefined;
  RegisterPatient: undefined;
  CareGaps: undefined;
  Profile: undefined;
};

export type DoctorTabParamList = {
  ConsultQueue: undefined;
  ReferralTracking: undefined;
  Profile: undefined;
};

export type AdminStackParamList = {
  AdminOverview: undefined;
  AdminUsers: undefined;
  CreateDoctor: undefined;
  CreateASHAWorker: undefined;
  CreatePatient: undefined;
  UserDetails: { userId: string; role: UserRole };
  FacilityManagement: undefined;
  CatchmentManagement: undefined;
  SystemHealth: undefined;
  AuditLog: undefined;
  AdminProfile: undefined;
};

export interface SessionState {
  currentRole: UserRole;
  userId: string;
  isAuthenticated: boolean;
}
