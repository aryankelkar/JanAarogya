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
  ChemistFlow: undefined;
};

export type PatientTabParamList = {
  CareJourney: undefined;
  Referrals: undefined;
  Facilities: undefined;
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
  DiagnosticTests: undefined;
  Profile: undefined;
};

export type ChemistTabParamList = {
  ChemistDashboard: undefined;
  ChemistDispensing: { prescriptionId?: string; patientId?: string } | undefined;
  ChemistInventory: undefined;
  Profile: undefined;
};

export type AdminStackParamList = {
  AdminOverview: undefined;
  AdminUsers: undefined;
  CreateDoctor: undefined;
  CreateASHAWorker: undefined;
  CreateChemist: undefined;
  CreatePatient: undefined;
  UserDetails: { userId: string; role: UserRole };
  FacilityManagement: undefined;
  AdminInventory: undefined;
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
