-- =============================================================================
-- JAN-AAROGYA (जन-आरोग्य) — PRODUCTION POSTGRES / SUPABASE DATABASE SCHEMA
-- Aligned with Architecture.md §4, §5, §7, §8, PRD.md, and Implementation Plan
-- Includes Master Facilities, Profiles, AccountPatients, Normalized Referral History,
-- Contextual RLS Helpers, and Lightweight Clinical Audit Events.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Custom Types / Enums
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('patient', 'asha', 'doctor', 'admin');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE facility_type AS ENUM ('sub_centre', 'phc', 'chc', 'sub_district_hospital', 'district_hospital');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE encounter_type AS ENUM ('triage', 'consultation', 'followup');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE encounter_status AS ENUM ('in_progress', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE risk_tier AS ENUM ('low', 'medium', 'high', 'emergency');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE referral_status AS ENUM ('Created', 'Accepted', 'Patient Reached', 'Consulted', 'Treatment', 'Follow-up', 'Completed');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE followup_status AS ENUM ('pending', 'completed', 'missed');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE care_gap_type AS ENUM ('stalled_referral', 'missed_followup', 'overdue_triage');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE provenance_type AS ENUM ('asha_entered', 'patient_entered', 'doctor_entered', 'rule_engine');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- -----------------------------------------------------------------------------
-- 2. Master Tables & Entity Definitions
-- -----------------------------------------------------------------------------

-- Master Facility Network (Static Reference Data)
CREATE TABLE IF NOT EXISTS public.facilities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  block TEXT NOT NULL,
  district TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- User Profiles (Linked to Supabase Auth auth.users)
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

-- Patients (with typed relational fields + JSON backward compatibility + Patient ID / PIN Auth)
CREATE TABLE IF NOT EXISTS public.patients (
  id TEXT PRIMARY KEY,
  patient_identifier TEXT UNIQUE,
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
  pin_hash TEXT,
  pin_salt TEXT,
  failed_auth_attempts INT NOT NULL DEFAULT 0,
  lockout_until TIMESTAMPTZ,
  version INT NOT NULL DEFAULT 1,
  is_deleted INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Shared Family Phone / Account Mapping
CREATE TABLE IF NOT EXISTS public.account_patients (
  id TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL CHECK (relationship IN ('self', 'spouse', 'child', 'parent', 'dependent', 'other')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, patient_id)
);

-- Encounters (Care Event Abstraction)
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

-- Vitals (with typed relational columns + provenance)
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

-- Symptoms (with provenance)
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

-- Risk Assessments (Triage Rule Engine Output)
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

-- Prescriptions (Immutable Doctor Orders)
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

-- Referrals (Active State)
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

-- Normalized Referral Status History (Append-Only Audit)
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

-- Asynchronous Consultation Messages
CREATE TABLE IF NOT EXISTS public.consultation_messages (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Follow-ups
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

-- Lightweight Clinical Audit Events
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

-- Notifications and Reminders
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

-- Reports / Documents
CREATE TABLE IF NOT EXISTS public.reports (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sync Log
CREATE TABLE IF NOT EXISTS public.sync_log (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  device_id TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL
);

-- Performance Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_identifier ON public.patients(patient_identifier);
CREATE INDEX IF NOT EXISTS idx_patients_asha ON public.patients(registered_by_asha_id);
CREATE INDEX IF NOT EXISTS idx_patients_village ON public.patients(village);
CREATE INDEX IF NOT EXISTS idx_account_patients_acc ON public.account_patients(account_id);
CREATE INDEX IF NOT EXISTS idx_encounters_patient ON public.encounters(patient_id);
CREATE INDEX IF NOT EXISTS idx_referrals_patient ON public.referrals(patient_id);

-- -----------------------------------------------------------------------------
-- 3. Seed Static Master Facilities
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 4. Reusable RLS Security Helper Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.auth_user_facility()
RETURNS TEXT AS $$
  SELECT facility_id FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.auth_user_catchment()
RETURNS TEXT AS $$
  SELECT assigned_catchment FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.has_patient_access(target_patient_id TEXT)
RETURNS BOOLEAN AS $$
DECLARE
  v_role TEXT;
  v_facility_id TEXT;
  v_catchment TEXT;
  v_user_id UUID;
BEGIN
  v_user_id := auth.uid();

  -- 1. Derive canonical role & scope strictly from tamper-proof profiles table
  SELECT role, facility_id, assigned_catchment
  INTO v_role, v_facility_id, v_catchment
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  -- 2. Admin: Explicitly ZERO individual clinical record access
  IF v_role = 'admin' THEN
    RETURN FALSE;
  END IF;

  -- 3. ASHA: Contextual access strictly based on explicit assignment OR exact catchment
  -- (No broad facility-wide access)
  IF v_role = 'asha' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = target_patient_id
        AND (
          p.assigned_asha_id = v_user_id
          OR (
            p.primary_facility_id = v_facility_id
            AND (v_catchment IS NOT NULL AND p.village = v_catchment)
          )
        )
    );
  END IF;

  -- 4. Doctor: Access strictly governed by active referrals to doctor's assigned facility
  IF v_role = 'doctor' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.referrals r
      WHERE r.patient_id = target_patient_id
        AND r.to_facility_id = v_facility_id
        AND r.status IN ('Created', 'Accepted', 'Patient Reached', 'Consulted', 'Treatment', 'Follow-up')
    );
  END IF;

  -- 5. Patient: Access strictly governed by verified account_patients junction
  IF v_role = 'patient' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.account_patients ap
      WHERE ap.account_id = v_user_id
        AND ap.patient_id = target_patient_id
    );
  END IF;

  RETURN FALSE;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) Policies
-- -----------------------------------------------------------------------------

ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symptoms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_gaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_log ENABLE ROW LEVEL SECURITY;

-- Facilities
DROP POLICY IF EXISTS "Facilities public read" ON public.facilities;
CREATE POLICY "Facilities public read" ON public.facilities FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Facilities admin write" ON public.facilities;
CREATE POLICY "Facilities admin write" ON public.facilities FOR ALL TO authenticated 
  USING (public.auth_user_role() = 'admin') WITH CHECK (public.auth_user_role() = 'admin');

-- Profiles
DROP POLICY IF EXISTS "Profiles read policy" ON public.profiles;
CREATE POLICY "Profiles read policy" ON public.profiles FOR SELECT TO authenticated 
  USING (id = auth.uid()::text OR role IN ('asha', 'doctor', 'admin'));

DROP POLICY IF EXISTS "Profiles self update" ON public.profiles;
CREATE POLICY "Profiles self update" ON public.profiles FOR UPDATE TO authenticated 
  USING (id = auth.uid()::text) WITH CHECK (id = auth.uid()::text);

-- Patients
DROP POLICY IF EXISTS "Patients access policy" ON public.patients;
CREATE POLICY "Patients access policy" ON public.patients FOR SELECT TO authenticated 
  USING (public.has_patient_access(id));

DROP POLICY IF EXISTS "Patients insert policy" ON public.patients;
CREATE POLICY "Patients insert policy" ON public.patients FOR INSERT TO authenticated 
  WITH CHECK (public.auth_user_role() IN ('asha', 'doctor', 'admin'));

DROP POLICY IF EXISTS "Patients update policy" ON public.patients;
CREATE POLICY "Patients update policy" ON public.patients FOR UPDATE TO authenticated 
  USING (public.has_patient_access(id)) WITH CHECK (public.has_patient_access(id));

-- Account Patients (Family accounts)
DROP POLICY IF EXISTS "Account patients select" ON public.account_patients;
CREATE POLICY "Account patients select" ON public.account_patients FOR SELECT TO authenticated 
  USING (account_id = auth.uid()::text OR public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Account patients write" ON public.account_patients;
CREATE POLICY "Account patients write" ON public.account_patients FOR INSERT TO authenticated 
  WITH CHECK (account_id = auth.uid()::text OR public.auth_user_role() IN ('asha', 'admin'));

-- Encounters
DROP POLICY IF EXISTS "Encounters select policy" ON public.encounters;
CREATE POLICY "Encounters select policy" ON public.encounters FOR SELECT TO authenticated 
  USING (public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Encounters insert policy" ON public.encounters;
CREATE POLICY "Encounters insert policy" ON public.encounters FOR INSERT TO authenticated 
  WITH CHECK (performed_by = auth.uid()::text OR public.auth_user_role() IN ('asha', 'doctor'));

DROP POLICY IF EXISTS "Encounters update policy" ON public.encounters;
CREATE POLICY "Encounters update policy" ON public.encounters FOR UPDATE TO authenticated 
  USING (performed_by = auth.uid()::text) WITH CHECK (performed_by = auth.uid()::text);

-- Vitals
DROP POLICY IF EXISTS "Vitals select policy" ON public.vitals;
CREATE POLICY "Vitals select policy" ON public.vitals FOR SELECT TO authenticated 
  USING (public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Vitals insert policy" ON public.vitals;
CREATE POLICY "Vitals insert policy" ON public.vitals FOR INSERT TO authenticated 
  WITH CHECK (recorded_by = auth.uid()::text OR public.auth_user_role() IN ('asha', 'doctor'));

-- Symptoms
DROP POLICY IF EXISTS "Symptoms select policy" ON public.symptoms;
CREATE POLICY "Symptoms select policy" ON public.symptoms FOR SELECT TO authenticated 
  USING (public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Symptoms insert policy" ON public.symptoms;
CREATE POLICY "Symptoms insert policy" ON public.symptoms FOR INSERT TO authenticated 
  WITH CHECK (public.has_patient_access(patient_id));

-- Risk Assessments
DROP POLICY IF EXISTS "Risk assessments select" ON public.risk_assessments;
CREATE POLICY "Risk assessments select" ON public.risk_assessments FOR SELECT TO authenticated 
  USING (public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Risk assessments insert" ON public.risk_assessments;
CREATE POLICY "Risk assessments insert" ON public.risk_assessments FOR INSERT TO authenticated 
  WITH CHECK (public.has_patient_access(patient_id));

-- Prescriptions
DROP POLICY IF EXISTS "Prescriptions select policy" ON public.prescriptions;
CREATE POLICY "Prescriptions select policy" ON public.prescriptions FOR SELECT TO authenticated 
  USING (public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Prescriptions insert policy" ON public.prescriptions;
CREATE POLICY "Prescriptions insert policy" ON public.prescriptions FOR INSERT TO authenticated 
  WITH CHECK (doctor_id = auth.uid()::text AND public.auth_user_role() = 'doctor');

-- Referrals
DROP POLICY IF EXISTS "Referrals select policy" ON public.referrals;
CREATE POLICY "Referrals select policy" ON public.referrals FOR SELECT TO authenticated 
  USING (
    created_by = auth.uid()::text 
    OR to_facility_id = public.auth_user_facility()
    OR to_facility_id IS NULL
    OR from_facility_id = public.auth_user_facility()
    OR public.auth_user_role() IN ('doctor', 'admin')
    OR public.has_patient_access(patient_id)
  );

DROP POLICY IF EXISTS "Referrals insert policy" ON public.referrals;
CREATE POLICY "Referrals insert policy" ON public.referrals FOR INSERT TO authenticated 
  WITH CHECK (created_by = auth.uid()::text OR public.auth_user_role() IN ('asha', 'doctor'));

DROP POLICY IF EXISTS "Referrals update policy" ON public.referrals;
CREATE POLICY "Referrals update policy" ON public.referrals FOR UPDATE TO authenticated 
  USING (
    to_facility_id = public.auth_user_facility() 
    OR to_facility_id IS NULL
    OR from_facility_id = public.auth_user_facility()
    OR created_by = auth.uid()::text
    OR public.auth_user_role() IN ('doctor', 'admin')
  )
  WITH CHECK (
    to_facility_id = public.auth_user_facility() 
    OR to_facility_id IS NOT NULL
    OR from_facility_id = public.auth_user_facility()
    OR created_by = auth.uid()::text
    OR public.auth_user_role() IN ('doctor', 'admin')
  );

-- Referral Status History
DROP POLICY IF EXISTS "Referral history select" ON public.referral_status_history;
CREATE POLICY "Referral history select" ON public.referral_status_history FOR SELECT TO authenticated 
  USING (EXISTS (SELECT 1 FROM public.referrals r WHERE r.id = referral_id AND (
    r.created_by = auth.uid()::text 
    OR r.to_facility_id = public.auth_user_facility()
    OR r.from_facility_id = public.auth_user_facility()
    OR public.has_patient_access(r.patient_id)
  )));

DROP POLICY IF EXISTS "Referral history insert" ON public.referral_status_history;
CREATE POLICY "Referral history insert" ON public.referral_status_history FOR INSERT TO authenticated 
  WITH CHECK (changed_by_id = auth.uid()::text OR public.auth_user_role() IN ('asha', 'doctor'));

-- Audit Events
DROP POLICY IF EXISTS "Audit events select" ON public.audit_events;
CREATE POLICY "Audit events select" ON public.audit_events FOR SELECT TO authenticated 
  USING (public.auth_user_role() IN ('admin', 'doctor'));

DROP POLICY IF EXISTS "Audit events insert" ON public.audit_events;
CREATE POLICY "Audit events insert" ON public.audit_events FOR INSERT TO authenticated 
  WITH CHECK (actor_id = auth.uid()::text);

-- Notifications & Reminders
DROP POLICY IF EXISTS "Notifications select policy" ON public.notifications_reminders;
CREATE POLICY "Notifications select policy" ON public.notifications_reminders FOR SELECT TO authenticated 
  USING (recipient_id = auth.uid()::text OR public.has_patient_access(patient_id));

DROP POLICY IF EXISTS "Notifications update policy" ON public.notifications_reminders;
CREATE POLICY "Notifications update policy" ON public.notifications_reminders FOR UPDATE TO authenticated 
  USING (recipient_id = auth.uid()::text) WITH CHECK (recipient_id = auth.uid()::text);

-- Sync Log
DROP POLICY IF EXISTS "Sync log insert policy" ON public.sync_log;
CREATE POLICY "Sync log insert policy" ON public.sync_log FOR INSERT TO authenticated WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 6. Trigger: Automatically Provision Profile on User Signup
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, role, name, phone, facility_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'role', 'patient'),
    COALESCE(NEW.raw_user_meta_data->>'name', 'New User'),
    COALESCE(NEW.raw_user_meta_data->>'phone', NEW.phone, ''),
    NEW.raw_user_meta_data->>'facility_id'
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    role = EXCLUDED.role,
    phone = EXCLUDED.phone,
    facility_id = EXCLUDED.facility_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 7. Server-Side Finite State Machine Trigger for Referrals
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_referral_transition()
RETURNS TRIGGER AS $$
DECLARE
  old_st TEXT;
  new_st TEXT;
BEGIN
  old_st := OLD.status;
  new_st := NEW.status;

  IF old_st = new_st THEN
    RETURN NEW;
  END IF;

  IF old_st = 'Created' AND new_st IN ('Routed', 'Accepted', 'Patient Reached', 'In Consultation', 'Cancelled') THEN
    RETURN NEW;
  ELSIF old_st = 'Routed' AND new_st IN ('Accepted', 'Patient Reached', 'In Consultation', 'Rejected', 'Cancelled') THEN
    RETURN NEW;
  ELSIF old_st = 'Accepted' AND new_st IN ('Patient Reached', 'In Consultation', 'Cancelled') THEN
    RETURN NEW;
  ELSIF old_st = 'Patient Reached' AND new_st IN ('In Consultation', 'Cancelled') THEN
    RETURN NEW;
  ELSIF old_st = 'In Consultation' AND new_st IN ('Consultation Completed', 'Consulted', 'Treatment Recorded', 'Treatment', 'Follow-up', 'Completed') THEN
    RETURN NEW;
  ELSIF old_st IN ('Consultation Completed', 'Consulted') AND new_st IN ('Treatment Recorded', 'Treatment', 'Follow-up', 'Completed') THEN
    RETURN NEW;
  ELSIF old_st IN ('Treatment Recorded', 'Treatment') AND new_st IN ('Follow-up', 'Completed') THEN
    RETURN NEW;
  ELSIF old_st = 'Follow-up' AND new_st IN ('Completed', 'In Consultation') THEN
    RETURN NEW;
  ELSE
    RAISE EXCEPTION 'Invalid referral status transition from % to %', old_st, new_st;
  END IF;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_validate_referral_transition ON public.referrals;
CREATE TRIGGER trg_validate_referral_transition
  BEFORE UPDATE OF status ON public.referrals
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_referral_transition();

-- -----------------------------------------------------------------------------
-- 8. Server-Side Care Gap Detection Sweep Function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.detect_care_gaps()
RETURNS INT AS $$
DECLARE
  gap_count INT := 0;
  r RECORD;
BEGIN
  -- 1. Detect Stalled Referrals (> 3 days without moving from Created)
  FOR r IN
    SELECT id, patient_id, created_at, to_facility_id
    FROM public.referrals
    WHERE status = 'Created'
      AND created_at < NOW() - INTERVAL '3 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.care_gaps
        WHERE patient_id = referrals.patient_id
          AND type = 'stalled_referral'
          AND resolved_at IS NULL
      )
  LOOP
    INSERT INTO public.care_gaps (id, patient_id, facility_id, type, description, detected_at)
    VALUES (
      'gap_stalled_' || r.id,
      r.patient_id,
      r.to_facility_id,
      'stalled_referral',
      'Urgent referral pending doctor intake for over 3 days.',
      NOW()
    );
    gap_count := gap_count + 1;
  END LOOP;

  -- 2. Detect Missed Follow-ups (due_date past and still pending)
  FOR r IN
    SELECT id, patient_id, due_date, assigned_asha_id
    FROM public.followups
    WHERE status = 'pending'
      AND due_date < CURRENT_DATE
      AND NOT EXISTS (
        SELECT 1 FROM public.care_gaps
        WHERE patient_id = followups.patient_id
          AND type = 'missed_followup'
          AND resolved_at IS NULL
      )
  LOOP
    INSERT INTO public.care_gaps (id, patient_id, assigned_asha_id, type, description, detected_at)
    VALUES (
      'gap_missed_' || r.id,
      r.patient_id,
      r.assigned_asha_id,
      'missed_followup',
      'Follow-up visit is overdue since ' || r.due_date::text || '.',
      NOW()
    );
    gap_count := gap_count + 1;
  END LOOP;

  RETURN gap_count;
END;
$$ LANGUAGE plpgsql;
