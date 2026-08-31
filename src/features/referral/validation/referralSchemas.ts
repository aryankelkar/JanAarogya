/**
 * Zod validation schemas for referral creation and status transitions.
 * Aligned with Architecture.md §10 and Rules.md §2 (Boundary validation).
 */

import { z } from 'zod';
import { ReferralStatus } from '../../../types/domain';

export const referralCreationSchema = z.object({
  patientId: z.string().min(1, 'Patient ID is required'),
  fromFacility: z.string().min(2, 'Origin facility/village is required'),
  toFacility: z.string().min(2, 'Destination health facility is required'),
  reason: z.string().min(3, 'Clinical reason for referral is required'),
  urgency: z.enum(['routine', 'urgent', 'emergency']).default('routine'),
});

export type ReferralCreationInput = z.infer<typeof referralCreationSchema>;

const referralStatuses: [ReferralStatus, ...ReferralStatus[]] = [
  'Created',
  'Accepted',
  'Patient Reached',
  'Consulted',
  'Treatment',
  'Follow-up',
  'Completed',
];

export const updateReferralStatusSchema = z.object({
  referralId: z.string().min(1, 'Referral ID is required'),
  nextStatus: z.enum(referralStatuses),
  notes: z.string().optional(),
});

export type UpdateReferralStatusInput = z.infer<typeof updateReferralStatusSchema>;
