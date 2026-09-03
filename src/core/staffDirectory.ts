/**
 * Canonical Deterministic Staff Directory for Jan-Aarogya.
 * Authoritatively defines standard healthcare workers, doctors, and administrators.
 * Used for multi-device authentication, profile derivation, and cloud synchronization.
 * Aligned with Architecture.md §2, PRD.md §1, and Production Authorization Model.
 */

import { UserRole } from '../types/domain';

export interface StaffAccountDef {
  id: string;
  staffIdentifier: string;
  email: string;
  phone: string;
  role: UserRole;
  name: string;
  facilityId: string;
  facilityName: string;
  assignedCatchment?: string;
  assignedBlock: string;
  administrativeScope?: string;
  defaultPassword: string;
}

export const CANONICAL_STAFF_ACCOUNTS: Record<string, StaffAccountDef> = {
  asha: {
    id: 'usr_asha_karjat_01',
    staffIdentifier: 'ASHA-MH-001',
    email: 'asha.kopri@janaarogya.gov.in',
    phone: '9876543210',
    role: 'asha',
    name: 'Sunita Shinde (ASHA)',
    facilityId: 'fac_khandas_phc',
    facilityName: 'Khandas Primary Health Centre',
    assignedCatchment: 'Kopri Village',
    assignedBlock: 'Karjat',
    defaultPassword: 'Password@123',
  },
  doctor: {
    id: 'usr_doc_karjat_01',
    staffIdentifier: 'DOC-MH-001',
    email: 'doctor.karjat@janaarogya.gov.in',
    phone: '9876543211',
    role: 'doctor',
    name: 'Dr. Ananya Deshmukh, MD',
    facilityId: 'fac_karjat_sdh',
    facilityName: 'Karjat Sub-District Hospital',
    assignedBlock: 'Karjat',
    defaultPassword: 'Password@123',
  },
  admin: {
    id: 'usr_admin_raigad_01',
    staffIdentifier: 'ADM-MH-000001',
    email: 'admin@janaarogya.gov.in',
    phone: '9876543212',
    role: 'admin',
    name: 'District Health Administrator (Raigad)',
    facilityId: 'fac_alibag_dh',
    facilityName: 'Alibag District Civil Hospital',
    assignedBlock: 'Alibag',
    administrativeScope: 'Statewide Health Administration',
    defaultPassword: 'Password@123',
  },
  chemist: {
    id: 'usr_chemist_karjat_01',
    staffIdentifier: 'JA-CHM-000001',
    email: 'chemist.karjat@janaarogya.gov.in',
    phone: '9876543213',
    role: 'chemist',
    name: 'Ramesh Patil (Pharmacist)',
    facilityId: 'fac_karjat_sdh',
    facilityName: 'Karjat Sub-District Hospital',
    assignedBlock: 'Karjat',
    defaultPassword: 'Password@123',
  },
};

/**
 * Resolve staff profile from user-provided identifier (email, staff ID, or phone).
 * Strictly requires exact matches to avoid cross-identity pollution.
 */
export function resolveCanonicalStaff(rawIdentifier: string): StaffAccountDef | null {
  if (!rawIdentifier) return null;
  const clean = rawIdentifier.trim().toLowerCase();
  const digitsOnly = clean.replace(/\D/g, '');

  for (const acc of Object.values(CANONICAL_STAFF_ACCOUNTS)) {
    if (acc.email.toLowerCase() === clean) return acc;
    if (acc.staffIdentifier.toLowerCase() === clean) return acc;
    if (acc.id.toLowerCase() === clean) return acc;
    if (digitsOnly.length === 10 && acc.phone === digitsOnly) return acc;
  }

  // Explicit demo aliases
  if (clean === 'asha' || clean === 'asha_1' || clean === 'asha-mh-001') return CANONICAL_STAFF_ACCOUNTS.asha;
  if (clean === 'doctor' || clean === 'doc_1' || clean === 'doc-mh-001') return CANONICAL_STAFF_ACCOUNTS.doctor;
  if (clean === 'admin' || clean === 'admin_1' || clean === 'adm-mh-000001') return CANONICAL_STAFF_ACCOUNTS.admin;
  if (clean === 'chemist' || clean === 'chemist_1' || clean === 'ja-chm-000001') return CANONICAL_STAFF_ACCOUNTS.chemist;

  return null;
}
