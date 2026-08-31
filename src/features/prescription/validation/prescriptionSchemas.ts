/**
 * Zod validation schemas for structured digital prescriptions.
 * Aligned with Architecture.md §11 and Rules.md §2 (Boundary validation).
 */

import { z } from 'zod';

export const prescriptionItemSchema = z.object({
  medicineName: z.string().min(2, 'Medicine name is required'),
  dosage: z.string().min(1, 'Dosage is required (e.g. 500mg or 1 tab)'),
  frequency: z.string().min(1, 'Frequency is required (e.g. 1-0-1 after meals)'),
  durationDays: z.number().int().min(1, 'Duration must be at least 1 day').max(90, 'Maximum 90 days'),
  instructions: z.string().optional(),
});

export const createPrescriptionSchema = z.object({
  patientId: z.string().min(1, 'Patient ID is required'),
  encounterId: z.string().optional(),
  doctorId: z.string().min(1, 'Doctor ID is required'),
  items: z.array(prescriptionItemSchema).min(1, 'At least one medicine item is required'),
  notes: z.string().optional(),
});

export type PrescriptionItemInput = z.infer<typeof prescriptionItemSchema>;
export type CreatePrescriptionInput = z.infer<typeof createPrescriptionSchema>;
