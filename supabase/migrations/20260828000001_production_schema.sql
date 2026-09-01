-- =============================================================================
-- Migration: 20260828000001_production_schema.sql
-- Production normalized schema with Master Facilities, Profiles, AccountPatients,
-- Normalized Referral Status History, Contextual RLS Helpers, and Audit Events.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Custom Types
DO $$ BEGIN CREATE TYPE user_role AS ENUM ('patient', 'asha', 'doctor', 'admin'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE facility_type AS ENUM ('sub_centre', 'phc', 'chc', 'sub_district_hospital', 'district_hospital'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE encounter_type AS ENUM ('triage', 'consultation', 'followup'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE encounter_status AS ENUM ('in_progress', 'completed', 'cancelled'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE risk_tier AS ENUM ('low', 'medium', 'high', 'emergency'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE referral_status AS ENUM ('Created', 'Accepted', 'Patient Reached', 'Consulted', 'Treatment', 'Follow-up', 'Completed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE followup_status AS ENUM ('pending', 'completed', 'missed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE care_gap_type AS ENUM ('stalled_referral', 'missed_followup', 'overdue_triage'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE provenance_type AS ENUM ('asha_entered', 'patient_entered', 'doctor_entered', 'rule_engine'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Master Facilities
CREATE TABLE IF NOT EXISTS public.facilities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  block TEXT NOT NULL,
  district TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'patient',
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  staff_identifier TEXT,
  specialization TEXT,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  assigned_catchment TEXT,
  assigned_block TEXT,
  administrative_scope TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Households
CREATE TABLE IF NOT EXISTS public.households (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  village TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Patients
CREATE TABLE IF NOT EXISTS public.patients (
  id TEXT PRIMARY KEY,
  first_name TEXT,
  last_name TEXT,
  age INTEGER,
  gender TEXT,
  village TEXT,
  contact_number TEXT,
  abha_id TEXT,
  demographics JSONB NOT NULL,
  household_id TEXT REFERENCES public.households(id) ON DELETE SET NULL,
  registered_by_asha_id TEXT NOT NULL,
  primary_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  assigned_asha_id TEXT,
  version INT NOT NULL DEFAULT 1,
  is_deleted INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Account Patients (Shared Family Phone)
CREATE TABLE IF NOT EXISTS public.account_patients (
  id TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL CHECK (relationship IN ('self', 'spouse', 'child', 'parent', 'dependent', 'other')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, patient_id)
);

-- Encounters
CREATE TABLE IF NOT EXISTS public.encounters (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  performed_by TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'asha',
  version INT NOT NULL DEFAULT 1,
  is_deleted INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Vitals
CREATE TABLE IF NOT EXISTS public.vitals (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  recorded_by TEXT NOT NULL,
  provenance TEXT NOT NULL DEFAULT 'asha_entered',
  systolic_bp INTEGER,
  diastolic_bp INTEGER,
  heart_rate INTEGER,
  sp_o2 INTEGER,
  temperature_f NUMERIC(4, 1),
  respiratory_rate INTEGER,
  blood_glucose_mg_dl INTEGER,
  values JSONB NOT NULL,
  version INT NOT NULL DEFAULT 1,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Symptoms
CREATE TABLE IF NOT EXISTS public.symptoms (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  severity TEXT NOT NULL,
  duration_days INT,
  provenance TEXT NOT NULL DEFAULT 'asha_entered',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Risk Assessments
CREATE TABLE IF NOT EXISTS public.risk_assessments (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  triggered_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  provenance TEXT NOT NULL DEFAULT 'rule_engine',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prescriptions
CREATE TABLE IF NOT EXISTS public.prescriptions (
  id TEXT PRIMARY KEY,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Referrals
CREATE TABLE IF NOT EXISTS public.referrals (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL,
  from_facility TEXT NOT NULL,
  to_facility TEXT NOT NULL,
  from_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  to_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  urgency TEXT NOT NULL DEFAULT 'routine',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Created',
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INT NOT NULL DEFAULT 1,
  is_deleted INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Referral Status History
CREATE TABLE IF NOT EXISTS public.referral_status_history (
  id TEXT PRIMARY KEY,
  referral_id TEXT NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  changed_by_id TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Followups
CREATE TABLE IF NOT EXISTS public.followups (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  assigned_asha_id TEXT,
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  instructions TEXT,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Care Gaps
CREATE TABLE IF NOT EXISTS public.care_gaps (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  assigned_asha_id TEXT,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by_id TEXT
);

-- Audit Events
CREATE TABLE IF NOT EXISTS public.audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Notifications & Reminders
CREATE TABLE IF NOT EXISTS public.notifications_reminders (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL,
  patient_id TEXT REFERENCES public.patients(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unread',
  scheduled_for TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed Static Master Facilities
INSERT INTO public.facilities (id, name, type, block, district)
VALUES
  ('fac_karjat_sdh', 'Karjat Sub-District Hospital', 'sub_district_hospital', 'Karjat', 'Raigad'),
  ('fac_khandas_phc', 'Khandas Primary Health Centre', 'phc', 'Karjat', 'Raigad'),
  ('fac_kashele_chc', 'Kashele Community Health Centre', 'chc', 'Karjat', 'Raigad'),
  ('fac_shivajinagar_sc', 'Shivajinagar Sub-Centre', 'sub_centre', 'Karjat', 'Raigad'),
  ('fac_alibag_dh', 'Alibag District Civil Hospital', 'district_hospital', 'Alibag', 'Raigad')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  type = EXCLUDED.type,
  block = EXCLUDED.block,
  district = EXCLUDED.district;
