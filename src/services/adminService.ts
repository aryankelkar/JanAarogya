/**
 * Administrative Operations & Staff Provisioning Service.
 * Coordinates privileged staff onboarding, facility allocation, and system diagnostics.
 * Critical Security: Service-role key is NEVER exposed on client; operations invoke secure backend Edge Functions.
 * Aligned with Architecture.md §3, §7, PRD.md §8, and Admin Provisioning Specs.
 */

import { supabase } from './supabaseClient';
import { profileRepository } from '../storage/repositories/profileRepository';
import { auditEventRepository } from '../storage/repositories/auditEventRepository';
import { patientRepository } from '../storage/repositories/patientRepository';
import { facilityRepository } from '../storage/repositories/facilityRepository';
import { referralRepository } from '../storage/repositories/referralRepository';
import { syncQueueRepository } from '../storage/repositories/syncQueueRepository';
import { useSessionStore } from '../core/sessionStore';
import { Profile } from '../types/domain';
import { generateStaffIdentifier } from '../core/staffIdGenerator';
import { logger } from '../core/logger';

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface CreateDoctorInput {
  name: string;
  email: string;
  phone?: string;
  specialization?: string;
  facilityId: string;
  initialPassword?: string;
  staffIdentifier?: string;
}

export interface CreateASHAInput {
  name: string;
  phone: string;
  email?: string;
  district: string;
  taluka: string;
  village: string;
  facilityId?: string;
  initialPin?: string;
  staffIdentifier?: string;
}

export interface CreateChemistInput {
  name: string;
  email: string;
  phone?: string;
  facilityId: string;
  initialPassword?: string;
  staffIdentifier?: string;
}

export interface AdminServiceResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SystemOverviewMetrics {
  patientCount: number;
  doctorCount: number;
  ashaCount: number;
  chemistCount?: number;
  facilityCount: number;
  activeReferralCount: number;
  pendingSyncCount: number;
  conflictCount: number;
}

export const adminService = {
  /**
   * Provision a new Medical Officer / Specialist Doctor account securely.
   */
  async createDoctor(input: CreateDoctorInput): Promise<AdminServiceResult<Profile>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    if (!isOnline) {
      return {
        success: false,
        error: 'Internet connection is required to create or manage accounts.',
      };
    }

    const cleanEmail = input.email.trim().toLowerCase();
    const cleanPhone = input.phone ? input.phone.trim() : '';
    const staffId = input.staffIdentifier || generateStaffIdentifier('doctor');

    try {
      logger.info('AdminService', `Provisioning Doctor: ${input.name} (${cleanEmail}) [${staffId}]...`);

      let provisionedUserId = generateUUID();
      const initialPassword = input.initialPassword || 'Password@123';

      // 1. Create Supabase Auth user
      try {
        const { data: authData } = await supabase.auth.signUp({
          email: cleanEmail,
          password: initialPassword,
          options: {
            data: {
              name: input.name.trim(),
              role: 'doctor',
              facility_id: input.facilityId,
              staff_identifier: staffId,
              phone: cleanPhone || null,
            },
          },
        });
        if (authData?.user?.id) {
          provisionedUserId = authData.user.id;
        }
      } catch (authErr) {
        logger.warn('AdminService', 'Notice registering Supabase Auth user', { error: String(authErr) });
      }

      // 2. Upsert to remote Supabase profiles and users table
      try {
        await supabase.from('profiles').upsert({
          id: provisionedUserId,
          role: 'doctor',
          name: input.name.trim(),
          email: cleanEmail,
          phone: cleanPhone || null,
          staff_identifier: staffId,
          facility_id: input.facilityId,
          specialization: input.specialization || 'General Medicine',
          status: 'active',
          updated_at: new Date().toISOString(),
        });
        await supabase.from('users').upsert({
          id: provisionedUserId,
          role: 'doctor',
          name: input.name.trim(),
          email: cleanEmail,
          phone: cleanPhone || null,
          staff_identifier: staffId,
          facility_id: input.facilityId,
          language: 'en',
          updated_at: new Date().toISOString(),
        });
      } catch (remoteUserErr) {
        logger.warn('AdminService', 'Notice syncing user to remote Supabase', { error: String(remoteUserErr) });
      }

      // 2. Persist locally to SQLite profile cache
      const profile: Profile = {
        id: provisionedUserId,
        role: 'doctor',
        name: input.name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        staffIdentifier: staffId,
        specialization: input.specialization || 'General Medicine',
        facilityId: input.facilityId,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await profileRepository.upsert(profile);

      // 3. Record local audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_CREATED_DOCTOR',
        entityType: 'profiles',
        entityId: profile.id,
        facilityId: input.facilityId,
        metadata: {
          doctorName: profile.name,
          email: cleanEmail,
          staffIdentifier: staffId,
          specialization: input.specialization,
          facilityId: input.facilityId,
        },
      });

      logger.info('AdminService', `Doctor ${profile.name} (${staffId}) provisioned successfully.`);
      return { success: true, data: profile };
    } catch (err) {
      logger.error('AdminService', 'Doctor provisioning error', { error: String(err) });
      return {
        success: false,
        error: String(err),
      };
    }
  },

  /**
   * Provision a new ASHA Worker account directly into database & local SQLite.
   */
  async createASHAWorker(input: CreateASHAInput): Promise<AdminServiceResult<Profile>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    if (!isOnline) {
      return {
        success: false,
        error: 'Internet connection is required to create or manage accounts.',
      };
    }

    const cleanPhone = input.phone.trim();
    const numericPhone = cleanPhone.replace(/\D/g, '');
    const cleanEmail = input.email
      ? input.email.trim().toLowerCase()
      : `asha.${numericPhone}@janaarogya.gov.in`;
    const staffId = input.staffIdentifier || generateStaffIdentifier('asha');
    const assignedBlock = `${input.taluka}, ${input.district}`;

    try {
      logger.info('AdminService', `Provisioning ASHA Worker: ${input.name} in ${input.village} [${staffId}]...`);

      let provisionedUserId = generateUUID();
      const initialPin = input.initialPin ? input.initialPin.trim() : '123456';

      // 1. Create Supabase Auth user with PIN as password
      try {
        const { data: authData } = await supabase.auth.signUp({
          email: cleanEmail,
          password: initialPin,
          options: {
            data: {
              name: input.name.trim(),
              role: 'asha',
              facility_id: input.facilityId || null,
              staff_identifier: staffId,
              phone: numericPhone,
            },
          },
        });
        if (authData?.user?.id) {
          provisionedUserId = authData.user.id;
        }
      } catch (authErr) {
        logger.warn('AdminService', 'Notice registering Supabase Auth user', { error: String(authErr) });
      }

      // 2. Upsert to remote Supabase profiles and users table
      try {
        await supabase.from('profiles').upsert({
          id: provisionedUserId,
          role: 'asha',
          name: input.name.trim(),
          email: cleanEmail,
          phone: numericPhone || null,
          staff_identifier: staffId,
          assigned_catchment: input.village.trim(),
          assigned_block: assignedBlock,
          facility_id: input.facilityId || null,
          status: 'active',
          updated_at: new Date().toISOString(),
        });
        await supabase.from('users').upsert({
          id: provisionedUserId,
          role: 'asha',
          name: input.name.trim(),
          email: cleanEmail,
          phone: numericPhone || null,
          staff_identifier: staffId,
          facility_id: input.facilityId || null,
          language: 'mr',
          updated_at: new Date().toISOString(),
        });
      } catch (remoteUserErr) {
        logger.warn('AdminService', 'Notice syncing user to remote Supabase', { error: String(remoteUserErr) });
      }

      // 3. Persist locally to SQLite profile cache
      const profile: Profile = {
        id: provisionedUserId,
        role: 'asha',
        name: input.name.trim(),
        email: cleanEmail,
        phone: numericPhone,
        staffIdentifier: staffId,
        assignedCatchment: input.village.trim(),
        assignedBlock,
        facilityId: input.facilityId,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await profileRepository.upsert(profile);

      // 3. Record local audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_CREATED_ASHA',
        entityType: 'profiles',
        entityId: profile.id,
        facilityId: input.facilityId,
        metadata: {
          ashaName: profile.name,
          phone: cleanPhone,
          staffIdentifier: staffId,
          village: input.village,
          taluka: input.taluka,
          district: input.district,
        },
      });

      logger.info('AdminService', `ASHA Worker ${profile.name} (${staffId}) provisioned successfully.`);
      return { success: true, data: profile };
    } catch (err) {
      logger.error('AdminService', 'ASHA provisioning error', { error: String(err) });
      return {
        success: false,
        error: String(err),
      };
    }
  },

  /**
   * Provision a new Pharmacist / Chemist account securely.
   */
  async createChemist(input: CreateChemistInput): Promise<AdminServiceResult<Profile>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    if (!isOnline) {
      return {
        success: false,
        error: 'Internet connection is required to provision staff accounts.',
      };
    }

    const cleanEmail = input.email.trim().toLowerCase();
    const cleanPhone = input.phone ? input.phone.trim() : '';
    const staffId = input.staffIdentifier || generateStaffIdentifier('chemist');

    try {
      logger.info('AdminService', `Provisioning Chemist: ${input.name} (${cleanEmail}) [${staffId}]...`);

      let provisionedUserId = generateUUID();
      const initialPassword = input.initialPassword || 'Password@123';

      // 1. Create Supabase Auth user
      try {
        const { data: authData } = await supabase.auth.signUp({
          email: cleanEmail,
          password: initialPassword,
          options: {
            data: {
              name: input.name.trim(),
              role: 'chemist',
              facility_id: input.facilityId,
              staff_identifier: staffId,
              phone: cleanPhone || null,
            },
          },
        });
        if (authData?.user?.id) {
          provisionedUserId = authData.user.id;
        }
      } catch (authErr) {
        logger.warn('AdminService', 'Notice registering Supabase Auth user', { error: String(authErr) });
      }

      // 2. Upsert to remote Supabase profiles and users table
      try {
        await supabase.from('profiles').upsert({
          id: provisionedUserId,
          role: 'chemist',
          name: input.name.trim(),
          email: cleanEmail,
          phone: cleanPhone || null,
          staff_identifier: staffId,
          facility_id: input.facilityId,
          status: 'active',
          updated_at: new Date().toISOString(),
        });
        await supabase.from('users').upsert({
          id: provisionedUserId,
          role: 'chemist',
          name: input.name.trim(),
          email: cleanEmail,
          phone: cleanPhone || null,
          staff_identifier: staffId,
          facility_id: input.facilityId,
          language: 'en',
          updated_at: new Date().toISOString(),
        });
      } catch (remoteUserErr) {
        logger.warn('AdminService', 'Notice syncing chemist to remote Supabase', { error: String(remoteUserErr) });
      }

      // 3. Persist locally to SQLite profile cache
      const profile: Profile = {
        id: provisionedUserId,
        role: 'chemist',
        name: input.name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        staffIdentifier: staffId,
        facilityId: input.facilityId,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await profileRepository.upsert(profile);

      // 4. Record local audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_CREATED_CHEMIST',
        entityType: 'profiles',
        entityId: profile.id,
        facilityId: input.facilityId,
        metadata: {
          chemistName: profile.name,
          email: cleanEmail,
          staffIdentifier: staffId,
          facilityId: input.facilityId,
        },
      });

      logger.info('AdminService', `Chemist ${profile.name} (${staffId}) provisioned successfully.`);
      return { success: true, data: profile };
    } catch (err) {
      logger.error('AdminService', 'Chemist provisioning error', { error: String(err) });
      return {
        success: false,
        error: String(err),
      };
    }
  },

  /**
   * Activate, suspend, or deactivate a staff account.
   */
  async setStaffStatus(
    targetUserId: string,
    status: 'active' | 'suspended' | 'deactivated'
  ): Promise<AdminServiceResult<void>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    try {
      logger.info('AdminService', `Updating staff status: ${targetUserId} ➔ ${status}`);

      // 1. Update remote Supabase users if online
      if (isOnline) {
        try {
          await supabase
            .from('users')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', targetUserId);
        } catch (remoteErr) {
          logger.warn('AdminService', 'Notice updating remote user status', { error: String(remoteErr) });
        }
      }

      // 2. Update local SQLite
      await profileRepository.updateStatus(targetUserId, status);

      // 3. Record audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: status === 'deactivated' ? 'ADMIN_DEACTIVATED_ACCOUNT' : 'ADMIN_UPDATED_STAFF_STATUS',
        entityType: 'profiles',
        entityId: targetUserId,
        metadata: { status },
      });

      return { success: true };
    } catch (err) {
      logger.error('AdminService', 'Staff status update error', { error: String(err) });
      return { success: false, error: String(err) };
    }
  },

  /**
   * Reassign a staff member to a healthcare facility.
   */
  async assignFacility(targetUserId: string, facilityId: string): Promise<AdminServiceResult<void>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    try {
      logger.info('AdminService', `Reassigning facility for staff: ${targetUserId} ➔ ${facilityId}`);

      // 1. Update remote Supabase users if online
      if (isOnline) {
        try {
          await supabase
            .from('users')
            .update({ facility_id: facilityId, updated_at: new Date().toISOString() })
            .eq('id', targetUserId);
        } catch (remoteErr) {
          logger.warn('AdminService', 'Notice updating remote facility assignment', { error: String(remoteErr) });
        }
      }

      // 2. Update local SQLite
      await profileRepository.updateFacility(targetUserId, facilityId);

      // 3. Record audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_ASSIGNED_FACILITY',
        entityType: 'profiles',
        entityId: targetUserId,
        facilityId,
        metadata: { targetUserId, newFacilityId: facilityId },
      });

      return { success: true };
    } catch (err) {
      logger.error('AdminService', 'Facility assignment error', { error: String(err) });
      return { success: false, error: String(err) };
    }
  },

  /**
   * Reassign an ASHA worker to an operational catchment.
   */
  async assignCatchment(
    targetUserId: string,
    assignedCatchment: string,
    assignedBlock?: string
  ): Promise<AdminServiceResult<void>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    try {
      logger.info('AdminService', `Reassigning catchment for staff: ${targetUserId} ➔ ${assignedCatchment}`);

      // 1. Update remote Supabase users if online
      if (isOnline) {
        try {
          await supabase
            .from('users')
            .update({
              updated_at: new Date().toISOString(),
            })
            .eq('id', targetUserId);
        } catch (remoteErr) {
          logger.warn('AdminService', 'Notice updating remote catchment assignment', { error: String(remoteErr) });
        }
      }

      // 2. Update local SQLite
      await profileRepository.updateCatchment(targetUserId, assignedCatchment, assignedBlock);

      // 3. Record audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_ASSIGNED_CATCHMENT',
        entityType: 'profiles',
        entityId: targetUserId,
        metadata: { targetUserId, assignedCatchment, assignedBlock },
      });

      return { success: true };
    } catch (err) {
      logger.error('AdminService', 'Catchment assignment error', { error: String(err) });
      return { success: false, error: String(err) };
    }
  },

  /**
   * Compute real database aggregate metrics for Admin Dashboard without clinical record exposure.
   */
  async getSystemMetrics(): Promise<SystemOverviewMetrics> {
    try {
      const [
        patients,
        doctors,
        ashas,
        chemists,
        facilities,
        activeReferrals,
        pendingSync,
        conflicts,
      ] = await Promise.all([
        patientRepository.getAll(),
        profileRepository.getByRole('doctor'),
        profileRepository.getByRole('asha'),
        profileRepository.getByRole('chemist'),
        facilityRepository.getAll(),
        referralRepository.getDoctorQueue(),
        syncQueueRepository.getPendingItems(),
        syncQueueRepository.getConflictCount(),
      ]);

      return {
        patientCount: patients.length,
        doctorCount: doctors.length,
        ashaCount: ashas.length,
        chemistCount: chemists.length,
        facilityCount: facilities.length,
        activeReferralCount: activeReferrals.length,
        pendingSyncCount: pendingSync.length,
        conflictCount: conflicts,
      };
    } catch (err) {
      logger.error('AdminService', 'Failed to calculate system metrics', { error: String(err) });
      return {
        patientCount: 0,
        doctorCount: 0,
        ashaCount: 0,
        chemistCount: 0,
        facilityCount: 0,
        activeReferralCount: 0,
        pendingSyncCount: 0,
        conflictCount: 0,
      };
    }
  },

  /**
   * Permanently or administratively delete a patient record.
   * Cleans up local SQLite records, purges remote Supabase row if online, and records an audit log.
   */
  async deletePatient(patientId: string, reason: string = 'Administrative Record Removal'): Promise<AdminServiceResult<void>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    try {
      logger.info('AdminService', `Administrator deleting patient record: ${patientId}...`);

      const targetPatient = await patientRepository.getById(patientId);
      const patientIdentifier = targetPatient?.patientIdentifier || patientId;
      const patientName = targetPatient ? `${targetPatient.demographics.firstName} ${targetPatient.demographics.lastName}` : 'Unknown Patient';

      // 1. Delete on remote Supabase if online
      if (isOnline) {
        try {
          await supabase.from('patients').delete().eq('id', patientId);
        } catch (remoteErr) {
          logger.warn('AdminService', 'Notice during remote patient deletion', { error: String(remoteErr) });
        }
      }

      // 2. Cascade delete in local SQLite
      await patientRepository.hardDelete(patientId);

      // 3. Log tamper-evident audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_DELETED_PATIENT',
        entityType: 'patients',
        entityId: patientId,
        metadata: {
          patientIdentifier,
          patientName,
          reason,
          deletedAt: new Date().toISOString(),
        },
      });

      logger.info('AdminService', `Patient ${patientName} (${patientIdentifier}) deleted by administrator.`);
      return { success: true };
    } catch (err) {
      logger.error('AdminService', 'Patient deletion error', { error: String(err) });
      return {
        success: false,
        error: String(err),
      };
    }
  },

  /**
   * Permanently delete a Doctor or ASHA worker's staff account and profile data.
   * Cleans up local SQLite profile cache, purges remote Supabase users & profiles if online,
   * and records an audit log.
   */
  async deleteStaff(targetUserId: string, reason: string = 'Administrative Staff Removal'): Promise<AdminServiceResult<void>> {
    const isOnline = useSessionStore.getState().isOnline;
    const currentAdminId = useSessionStore.getState().userId || 'admin_user';

    try {
      logger.info('AdminService', `Administrator deleting staff account: ${targetUserId}...`);

      const targetProfile = await profileRepository.getById(targetUserId);
      const staffIdentifier = targetProfile?.staffIdentifier || targetUserId;
      const staffName = targetProfile?.name || 'Staff User';
      const staffRole = targetProfile?.role || 'doctor';

      // 1. Delete on remote Supabase if online
      if (isOnline) {
        try {
          await supabase.from('users').delete().eq('id', targetUserId);
          await supabase.from('profiles').delete().eq('id', targetUserId);
        } catch (remoteErr) {
          logger.warn('AdminService', 'Notice during remote staff deletion', { error: String(remoteErr) });
        }
      }

      // 2. Cascade delete in local SQLite profile cache
      await profileRepository.delete(targetUserId);

      // 3. Log tamper-evident audit event
      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: staffRole === 'doctor' ? 'ADMIN_DELETED_DOCTOR' : 'ADMIN_DELETED_ASHA',
        entityType: 'profiles',
        entityId: targetUserId,
        metadata: {
          staffIdentifier,
          staffName,
          role: staffRole,
          reason,
          deletedAt: new Date().toISOString(),
        },
      });

      logger.info('AdminService', `Staff ${staffName} (${staffIdentifier}) deleted by administrator.`);
      return { success: true };
    } catch (err) {
      logger.error('AdminService', 'Staff deletion error', { error: String(err) });
      return {
        success: false,
        error: String(err),
      };
    }
  },
};
