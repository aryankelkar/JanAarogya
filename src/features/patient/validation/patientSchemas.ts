/**
 * Zod validation schemas for Patient Registration and Vitals Entry.
 * Aligned with Architecture.md §16 and Rules.md §3 (Boundary validation).
 */

import { z } from 'zod';
import { validateMaharashtraHierarchy } from '../../../core/geographicData';

export const patientRegistrationSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(2, { message: 'First name must be at least 2 characters' })
      .max(50, { message: 'First name cannot exceed 50 characters' }),
    lastName: z
      .string()
      .trim()
      .min(1, { message: 'Last name is required' })
      .max(50, { message: 'Last name cannot exceed 50 characters' }),
    age: z
      .number({ invalid_type_error: 'Age must be a valid number' })
      .int({ message: 'Age must be an integer' })
      .min(0, { message: 'Age cannot be negative' })
      .max(125, { message: 'Age cannot exceed 125' }),
    gender: z.enum(['male', 'female', 'other'], {
      errorMap: () => ({ message: 'Please select a valid gender' }),
    }),
    village: z
      .string()
      .trim()
      .min(2, { message: 'Village name is required' })
      .max(100, { message: 'Village name cannot exceed 100 characters' }),
    district: z.string().trim().optional(),
    taluka: z.string().trim().optional(),
    state: z.string().trim().optional(),
    address: z.string().trim().optional(),
    contactNumber: z
      .string()
      .trim()
      .regex(/^(\+91[\-\s]?)?[6-9]\d{9}$/, { message: 'Enter a valid 10-digit Indian phone number' })
      .optional()
      .or(z.literal('')),
    abhaId: z
      .string()
      .trim()
      .regex(/^\d{14}$/, { message: 'ABHA ID must be a 14-digit number' })
      .optional()
      .or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.district && data.taluka) {
      const geoCheck = validateMaharashtraHierarchy(data.district, data.taluka, data.village);
      if (!geoCheck.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: geoCheck.error || 'Invalid geographic hierarchy',
          path: ['taluka'],
        });
      }
    }
  });

export type PatientRegistrationInput = z.infer<typeof patientRegistrationSchema>;

export const vitalsEntrySchema = z.object({
  systolicBp: z
    .number({ invalid_type_error: 'Systolic BP must be a number' })
    .int()
    .min(50, { message: 'Systolic BP too low (min 50)' })
    .max(260, { message: 'Systolic BP too high (max 260)' })
    .optional(),
  diastolicBp: z
    .number({ invalid_type_error: 'Diastolic BP must be a number' })
    .int()
    .min(30, { message: 'Diastolic BP too low (min 30)' })
    .max(160, { message: 'Diastolic BP too high (max 160)' })
    .optional(),
  heartRate: z
    .number({ invalid_type_error: 'Heart rate must be a number' })
    .int()
    .min(30, { message: 'Heart rate too low (min 30)' })
    .max(220, { message: 'Heart rate too high (max 220)' })
    .optional(),
  spO2: z
    .number({ invalid_type_error: 'SpO2 must be a number' })
    .int()
    .min(50, { message: 'SpO2 must be at least 50%' })
    .max(100, { message: 'SpO2 cannot exceed 100%' })
    .optional(),
  temperatureFahrenheit: z
    .number({ invalid_type_error: 'Temperature must be a number' })
    .min(90, { message: 'Temperature too low (min 90°F)' })
    .max(110, { message: 'Temperature too high (max 110°F)' })
    .optional(),
  temperatureCelsius: z
    .number({ invalid_type_error: 'Temperature must be a number' })
    .min(32.2, { message: 'Temperature too low (min 32.2°C)' })
    .max(43.3, { message: 'Temperature too high (max 43.3°C)' })
    .optional(),
  temperatureUnit: z.enum(['C', 'F']).optional(),
  respiratoryRate: z
    .number({ invalid_type_error: 'Respiratory rate must be a number' })
    .int()
    .min(8, { message: 'Respiratory rate too low (min 8)' })
    .max(60, { message: 'Respiratory rate too high (max 60)' })
    .optional(),
  bloodGlucoseMgDl: z
    .number({ invalid_type_error: 'Blood glucose must be a number' })
    .int()
    .min(20, { message: 'Blood glucose too low (min 20)' })
    .max(600, { message: 'Blood glucose too high (max 600)' })
    .optional(),
  symptomDescription: z.string().trim().max(300).optional(),
  symptomSeverity: z.enum(['mild', 'moderate', 'severe']).default('mild'),
  symptomDurationDays: z.number().int().min(0).max(365).optional(),
});

export type VitalsEntryInput = z.infer<typeof vitalsEntrySchema>;
