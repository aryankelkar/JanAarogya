/**
 * Input validation schemas for authentication.
 * Enforces Zod validation at the boundary per Rules.md §4.
 */

import { z } from 'zod';
import { normalizePhoneNumber, isValidIndianMobile } from '../../../core/phoneUtils';

export const patientIdAuthSchema = z.object({
  patientIdentifier: z
    .string()
    .trim()
    .min(5, { message: 'Please enter your Patient ID (e.g. JA-RG-482917)' }),
  pin: z
    .string()
    .trim()
    .length(6, { message: 'PIN must be exactly 6 digits' })
    .regex(/^\d{6}$/, { message: 'PIN must contain only numbers' }),
});

export const patientPhonePinAuthSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine((val) => isValidIndianMobile(val), {
      message: 'Please enter a valid 10-digit Indian mobile number',
    })
    .transform((val) => normalizePhoneNumber(val)),
  pin: z
    .string()
    .trim()
    .length(6, { message: 'PIN must be exactly 6 digits' })
    .regex(/^\d{6}$/, { message: 'PIN must contain only numbers' }),
});

export const phoneAuthSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(10, { message: 'Phone number must be at least 10 digits' })
    .max(15, { message: 'Phone number must not exceed 15 digits' })
    .regex(/^[0-9+\s-]+$/, { message: 'Invalid phone number format' }),
  otp: z
    .string()
    .trim()
    .length(6, { message: 'OTP must be exactly 6 digits' })
    .optional(),
});

export const emailAuthSchema = z.object({
  email: z
    .string()
    .trim()
    .email({ message: 'Please enter a valid email address' }),
  password: z
    .string()
    .min(6, { message: 'Password must be at least 6 characters' }),
});

export const userRegistrationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { message: 'Name must be at least 2 characters' }),
  role: z.enum(['patient', 'asha', 'doctor', 'chemist', 'admin']),
  phone: z
    .string()
    .trim()
    .min(10, { message: 'Phone number must be at least 10 digits' }),
  language: z.enum(['en', 'hi', 'mr']).default('en'),
});

export type PatientIdAuthInput = z.infer<typeof patientIdAuthSchema>;
export type PatientPhonePinAuthInput = z.infer<typeof patientPhonePinAuthSchema>;
export type PhoneAuthInput = z.infer<typeof phoneAuthSchema>;
export type EmailAuthInput = z.infer<typeof emailAuthSchema>;
export type UserRegistrationInput = z.infer<typeof userRegistrationSchema>;
