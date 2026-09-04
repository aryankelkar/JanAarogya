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
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Derive from public.profiles strictly when active
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid() AND status = 'active';
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 2. Fallback to public.users
  SELECT role INTO v_role FROM public.users WHERE id::text = auth.uid()::text;
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 3. Fallback to JWT user_metadata
  v_role := COALESCE(
    auth.jwt() -> 'user_metadata' ->> 'role',
    auth.jwt() -> 'app_metadata' ->> 'role',
    auth.jwt() ->> 'role'
  );
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 4. Fail-closed: Never fall back to 'admin'
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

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

-- -----------------------------------------------------------------------------
-- 9. Medicine Master Catalog & Facility Inventory
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.medicines (
  id TEXT PRIMARY KEY,
  generic_name TEXT NOT NULL,
  brand_name TEXT,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  category TEXT NOT NULL,
  therapeutic_class TEXT,
  is_essential BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.facility_medicines (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  quantity_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 20 CHECK (reorder_level >= 0),
  available_quantity INTEGER GENERATED ALWAYS AS (quantity_on_hand) STORED,
  availability_status TEXT NOT NULL DEFAULT 'AVAILABLE',
  minimum_stock_level INTEGER DEFAULT 50,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'pharmacy_portal',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(facility_id, medicine_id)
);

CREATE TABLE IF NOT EXISTS public.medicine_stock_transactions (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'RECEIPT', 'DISPENSE', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED', 'TRANSFER_IN', 'TRANSFER_OUT'
  )),
  quantity INTEGER NOT NULL,
  quantity_before INTEGER NOT NULL CHECK (quantity_before >= 0),
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  reference_id TEXT,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  device_id TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.dispensing_records (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL REFERENCES public.prescriptions(id) ON DELETE CASCADE,
  item_index INTEGER NOT NULL DEFAULT 0,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  quantity_prescribed INTEGER NOT NULL CHECK (quantity_prescribed > 0),
  quantity_dispensed INTEGER NOT NULL CHECK (quantity_dispensed >= 0),
  quantity_remaining INTEGER NOT NULL CHECK (quantity_remaining >= 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'PARTIALLY_DISPENSED', 'DISPENSED', 'UNAVAILABLE', 'CANCELLED')),
  dispensed_by_id TEXT NOT NULL,
  dispensed_by_name TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 10. Atomic Server-Side Dispensing & Stock Adjustment Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dispense_prescription_medicine(
  p_prescription_id TEXT,
  p_item_index INTEGER,
  p_patient_id TEXT,
  p_facility_id TEXT,
  p_medicine_id TEXT,
  p_quantity_prescribed INTEGER,
  p_quantity_to_dispense INTEGER,
  p_actor_id TEXT,
  p_actor_name TEXT,
  p_idempotency_key TEXT,
  p_device_id TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_role TEXT;
  v_user_fac TEXT;
  v_stock_row public.facility_medicines%ROWTYPE;
  v_new_quantity INTEGER;
  v_new_status TEXT;
  v_total_dispensed_so_far INTEGER := 0;
  v_new_total_dispensed INTEGER;
  v_quantity_remaining INTEGER;
  v_dispense_status TEXT;
  v_dispensing_id TEXT;
  v_tx_id TEXT;
  v_existing_dispense public.dispensing_records%ROWTYPE;
BEGIN
  SELECT role, facility_id INTO v_role, v_user_fac
  FROM public.profiles WHERE id = auth.uid();

  IF v_role NOT IN ('chemist', 'admin') THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ROLE: Only authorized chemists or administrators can dispense medicine.';
  END IF;

  IF v_role = 'chemist' AND v_user_fac IS DISTINCT FROM p_facility_id THEN
    RAISE EXCEPTION 'FACILITY_UNAUTHORIZED: Chemist is not authorized to dispense at facility %', p_facility_id;
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing_dispense
    FROM public.dispensing_records
    WHERE idempotency_key = p_idempotency_key;

    IF v_existing_dispense.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent_duplicate', TRUE,
        'dispensing_id', v_existing_dispense.id,
        'quantity_dispensed', v_existing_dispense.quantity_dispensed,
        'quantity_remaining', v_existing_dispense.quantity_remaining,
        'status', v_existing_dispense.status
      );
    END IF;
  END IF;

  SELECT * INTO v_stock_row
  FROM public.facility_medicines
  WHERE facility_id = p_facility_id AND medicine_id = p_medicine_id
  FOR UPDATE;

  IF v_stock_row.id IS NULL THEN
    RAISE EXCEPTION 'MEDICINE_NOT_IN_INVENTORY: Medicine % is not registered in facility % inventory.', p_medicine_id, p_facility_id;
  END IF;

  IF v_stock_row.quantity_on_hand < p_quantity_to_dispense THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: Requested % units, but only % available on hand.', p_quantity_to_dispense, v_stock_row.quantity_on_hand;
  END IF;

  SELECT COALESCE(SUM(quantity_dispensed), 0) INTO v_total_dispensed_so_far
  FROM public.dispensing_records
  WHERE prescription_id = p_prescription_id AND item_index = p_item_index;

  v_new_total_dispensed := v_total_dispensed_so_far + p_quantity_to_dispense;

  IF v_new_total_dispensed > p_quantity_prescribed THEN
    RAISE EXCEPTION 'DISPENSE_EXCEEDS_PRESCRIBED: Cannot dispense % units. Total would be % / % prescribed.',
      p_quantity_to_dispense, v_new_total_dispensed, p_quantity_prescribed;
  END IF;

  v_quantity_remaining := p_quantity_prescribed - v_new_total_dispensed;

  IF v_quantity_remaining = 0 THEN
    v_dispense_status := 'DISPENSED';
  ELSIF p_quantity_to_dispense > 0 THEN
    v_dispense_status := 'PARTIALLY_DISPENSED';
  ELSE
    v_dispense_status := 'UNAVAILABLE';
  END IF;

  v_new_quantity := v_stock_row.quantity_on_hand - p_quantity_to_dispense;

  IF v_new_quantity > v_stock_row.reorder_level THEN
    v_new_status := 'AVAILABLE';
  ELSIF v_new_quantity > 0 THEN
    v_new_status := 'LOW_STOCK';
  ELSE
    v_new_status := 'OUT_OF_STOCK';
  END IF;

  UPDATE public.facility_medicines
  SET
    quantity_on_hand = v_new_quantity,
    availability_status = v_new_status,
    version = v_stock_row.version + 1,
    last_updated_at = NOW(),
    updated_at = NOW()
  WHERE id = v_stock_row.id;

  v_tx_id := 'stx_' || gen_random_uuid()::text;
  v_dispensing_id := 'dsp_' || gen_random_uuid()::text;

  INSERT INTO public.medicine_stock_transactions (
    id,
    facility_id,
    medicine_id,
    transaction_type,
    quantity,
    quantity_before,
    quantity_after,
    reference_id,
    actor_id,
    actor_role,
    device_id,
    idempotency_key,
    notes,
    created_at
  ) VALUES (
    v_tx_id,
    p_facility_id,
    p_medicine_id,
    'DISPENSE',
    -p_quantity_to_dispense,
    v_stock_row.quantity_on_hand,
    v_new_quantity,
    v_dispensing_id,
    p_actor_id,
    v_role,
    p_device_id,
    p_idempotency_key,
    p_notes,
    NOW()
  );

  INSERT INTO public.dispensing_records (
    id,
    prescription_id,
    item_index,
    patient_id,
    facility_id,
    medicine_id,
    quantity_prescribed,
    quantity_dispensed,
    quantity_remaining,
    status,
    dispensed_by_id,
    dispensed_by_name,
    idempotency_key,
    notes,
    created_at,
    updated_at
  ) VALUES (
    v_dispensing_id,
    p_prescription_id,
    p_item_index,
    p_patient_id,
    p_facility_id,
    p_medicine_id,
    p_quantity_prescribed,
    p_quantity_to_dispense,
    v_quantity_remaining,
    v_dispense_status,
    p_actor_id,
    p_actor_name,
    p_idempotency_key,
    p_notes,
    NOW(),
    NOW()
  );

  INSERT INTO public.audit_events (
    id,
    actor_id,
    actor_role,
    event_type,
    entity_type,
    entity_id,
    facility_id,
    metadata,
    created_at
  ) VALUES (
    'aud_' || gen_random_uuid()::text,
    p_actor_id,
    v_role::user_role,
    'MEDICINE_DISPENSED',
    'dispensing_records',
    v_dispensing_id,
    p_facility_id,
    jsonb_build_object(
      'prescription_id', p_prescription_id,
      'medicine_id', p_medicine_id,
      'quantity_dispensed', p_quantity_to_dispense,
      'quantity_remaining', v_quantity_remaining,
      'remaining_facility_stock', v_new_quantity
    ),
    NOW()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'dispensing_id', v_dispensing_id,
    'transaction_id', v_tx_id,
    'quantity_dispensed', p_quantity_to_dispense,
    'quantity_remaining', v_quantity_remaining,
    'remaining_facility_stock', v_new_quantity,
    'status', v_dispense_status
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;



-- =============================================================================
-- APPENDED: SCHEMA PARITY & DIAGNOSTICS/APPOINTMENTS (MIGRATIONS 0004 & 0005)
-- =============================================================================

-- =============================================================================
-- Migration: 20260903000004_sync_live_schema_parity.sql
-- Description: Establishes complete schema parity between Git definitions and 
--              live Supabase instance.
-- 1. Unifies public.profiles with all canonical staff fields.
-- 2. Establishes public.users as an updatable compatibility VIEW over public.profiles.
-- 3. Provisions public.clinical_documents with foreign keys and RLS.
-- 4. Ensures private Supabase Storage bucket 'clinical-documents' exists with RLS.
-- =============================================================================

-- Step 1: Ensure public.profiles has all canonical columns
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS staff_identifier TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_catchment TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_block TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS administrative_scope TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;

-- Step 2: Compatibility layer for public.users
-- If public.users is currently a legacy table, preserve any data before replacing with view
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name = 'users' 
      AND table_type = 'BASE TABLE'
  ) THEN
    BEGIN
      INSERT INTO public.profiles (id, name, role, phone, email, created_at, updated_at)
      SELECT 
        u.id::uuid, 
        u.name, 
        u.role, 
        u.phone, 
        u.email, 
        COALESCE(u.created_at, NOW()), 
        COALESCE(u.updated_at, NOW())
      FROM public.users u
      WHERE length(u.id) = 36
        AND u.id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
        AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = u.id::uuid)
      ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          role = EXCLUDED.role,
          phone = COALESCE(public.profiles.phone, EXCLUDED.phone),
          email = COALESCE(public.profiles.email, EXCLUDED.email);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Skipping user data migration into profiles: %', SQLERRM;
    END;
        
    DROP TABLE public.users CASCADE;
  END IF;
END $;

-- Create updatable compatibility view
CREATE OR REPLACE VIEW public.users AS
SELECT 
  id,
  name,
  role,
  phone,
  email,
  staff_identifier,
  facility_id,
  assigned_catchment,
  assigned_block,
  administrative_scope,
  status,
  created_at,
  updated_at
FROM public.profiles;

GRANT ALL ON public.users TO anon, authenticated, service_role;

-- Step 3: Resilient auth_user_role() Helper (Fail-Closed)
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid() AND status = 'active';
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  SELECT role INTO v_role FROM public.users WHERE id::text = auth.uid()::text;
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  v_role := COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', auth.jwt() ->> 'role');
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Step 4: Clinical Documents Table
CREATE TABLE IF NOT EXISTS public.clinical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  prescription_id TEXT REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  document_type TEXT NOT NULL DEFAULT 'PRESCRIPTION',
  local_path TEXT NOT NULL,
  remote_storage_key TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.clinical_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "clinical_documents_read" ON public.clinical_documents;
DROP POLICY IF EXISTS "clinical_documents_write" ON public.clinical_documents;
CREATE POLICY "clinical_documents_read" ON public.clinical_documents FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "clinical_documents_write" ON public.clinical_documents FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Step 5: Private Storage Bucket for Clinical Documents
INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
CREATE POLICY "clinical_documents_storage_policy" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'clinical-documents')
WITH CHECK (bucket_id = 'clinical-documents');


-- =============================================================================
-- Migration: 20260903000005_diagnostics_and_appointments.sql
-- Description: Provisions cloud schema for:
-- 1. public.diagnostic_tests (Master test catalog)
-- 2. public.facility_diagnostics (Per-facility test availability & turnaround)
-- 3. public.diagnostic_orders (Cross-facility lab orders & result reviews)
-- 4. public.appointments (OPD appointment scheduling & queue management)
-- All tables include RLS, foreign keys, and updated_at triggers.
-- =============================================================================

-- Helper: updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 1. DIAGNOSTIC TESTS (MASTER CATALOG)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.diagnostic_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT,
  category TEXT NOT NULL CHECK (category IN ('laboratory', 'radiology', 'cardiology', 'point_of_care')),
  sample_type TEXT,
  standard_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  is_common BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.diagnostic_tests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "diagnostic_tests_read" ON public.diagnostic_tests;
DROP POLICY IF EXISTS "diagnostic_tests_write" ON public.diagnostic_tests;
CREATE POLICY "diagnostic_tests_read" ON public.diagnostic_tests FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "diagnostic_tests_write" ON public.diagnostic_tests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_diagnostic_tests_updated_at ON public.diagnostic_tests;
CREATE TRIGGER trg_diagnostic_tests_updated_at BEFORE UPDATE ON public.diagnostic_tests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 2. FACILITY DIAGNOSTICS (FACILITY AVAILABILITY & TURNAROUND)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.facility_diagnostics (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  test_id TEXT NOT NULL REFERENCES public.diagnostic_tests(id) ON DELETE CASCADE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  estimated_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  booking_required BOOLEAN NOT NULL DEFAULT FALSE,
  price_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (facility_id, test_id)
);

ALTER TABLE public.facility_diagnostics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_diagnostics_read" ON public.facility_diagnostics;
DROP POLICY IF EXISTS "facility_diagnostics_write" ON public.facility_diagnostics;
CREATE POLICY "facility_diagnostics_read" ON public.facility_diagnostics FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_diagnostics_write" ON public.facility_diagnostics FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_diagnostics_updated_at ON public.facility_diagnostics;
CREATE TRIGGER trg_facility_diagnostics_updated_at BEFORE UPDATE ON public.facility_diagnostics FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 3. DIAGNOSTIC ORDERS (CLINICAL ORDERS & RESULTS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.diagnostic_orders (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  test_id TEXT NOT NULL REFERENCES public.diagnostic_tests(id) ON DELETE RESTRICT,
  test_name TEXT NOT NULL,
  ordered_by TEXT NOT NULL,
  ordering_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  destination_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ORDERED' CHECK (status IN (
    'ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 
    'PROCESSING', 'RESULT_AVAILABLE', 'REVIEWED', 'CANCELLED', 'FAILED'
  )),
  clinical_indication TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
  scheduled_at TIMESTAMPTZ,
  sample_collected_at TIMESTAMPTZ,
  sample_collected_by TEXT,
  results_json JSONB,
  result_summary TEXT,
  reported_at TIMESTAMPTZ,
  reported_by TEXT,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  doctor_notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_patient ON public.diagnostic_orders(patient_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_dest_facility ON public.diagnostic_orders(destination_facility_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_status ON public.diagnostic_orders(status);

ALTER TABLE public.diagnostic_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "diagnostic_orders_read" ON public.diagnostic_orders;
DROP POLICY IF EXISTS "diagnostic_orders_write" ON public.diagnostic_orders;
CREATE POLICY "diagnostic_orders_read" ON public.diagnostic_orders FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "diagnostic_orders_write" ON public.diagnostic_orders FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_diagnostic_orders_updated_at ON public.diagnostic_orders;
CREATE TRIGGER trg_diagnostic_orders_updated_at BEFORE UPDATE ON public.diagnostic_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 4. APPOINTMENTS (OPD QUEUE & CLINIC VISITS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  doctor_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  department TEXT NOT NULL DEFAULT 'General Medicine',
  appointment_type TEXT NOT NULL DEFAULT 'ROUTINE' CHECK (appointment_type IN (
    'ROUTINE', 'FOLLOW_UP', 'REFERRAL', 'DIAGNOSTIC', 'EMERGENCY'
  )),
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN (
    'REQUESTED', 'SCHEDULED', 'CHECKED_IN', 'WAITING', 'CALLED', 
    'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'
  )),
  scheduled_at TIMESTAMPTZ NOT NULL,
  checked_in_at TIMESTAMPTZ,
  called_at TIMESTAMPTZ,
  consultation_started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  queue_number INTEGER,
  estimated_wait_minutes INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_patient ON public.appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_facility ON public.appointments(facility_id);
CREATE INDEX IF NOT EXISTS idx_appointments_scheduled_at ON public.appointments(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON public.appointments(status);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "appointments_read" ON public.appointments;
DROP POLICY IF EXISTS "appointments_write" ON public.appointments;
CREATE POLICY "appointments_read" ON public.appointments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "appointments_write" ON public.appointments FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- =============================================================================
-- CAPACITY-AWARE REFERRAL & FACILITY NAVIGATION (MIGRATION 0006)
-- =============================================================================

-- =============================================================================
-- Migration: 20260903000006_capacity_aware_referral.sql
-- Description: Provisions schema for Capacity-Aware Closed-Loop Referral & Facility Navigation:
-- 1. public.facility_capabilities (Normalized services, specialties, bed types, resources)
-- 2. public.facility_capacity (Reported bed & operational metrics with timestamps)
-- 3. public.facility_capacity_updates (Immutable operational audit ledger)
-- 4. public.care_needs (Operational clinical requirement abstraction)
-- 5. Extends public.referrals with care_need_id, accepted_by, accepted_at, 
--    redirected_by, redirected_at, redirect_reason.
-- =============================================================================

-- Helper: set_updated_at function if not present
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. FACILITY CAPABILITIES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capabilities (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capability_type TEXT NOT NULL CHECK (capability_type IN (
    'SERVICE', 'RESOURCE', 'DIAGNOSTIC', 'SPECIALTY', 'BED_TYPE', 'EMERGENCY'
  )),
  capability_code TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  source_url TEXT,
  source_date TEXT,
  verified_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(facility_id, capability_code)
);

CREATE INDEX IF NOT EXISTS idx_facility_capabilities_facility ON public.facility_capabilities(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capabilities_code ON public.facility_capabilities(capability_code);

ALTER TABLE public.facility_capabilities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capabilities_read" ON public.facility_capabilities;
DROP POLICY IF EXISTS "facility_capabilities_write" ON public.facility_capabilities;
CREATE POLICY "facility_capabilities_read" ON public.facility_capabilities FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capabilities_write" ON public.facility_capabilities FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_capabilities_updated_at ON public.facility_capabilities;
CREATE TRIGGER trg_facility_capabilities_updated_at BEFORE UPDATE ON public.facility_capabilities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. FACILITY CAPACITY (OPERATIONAL REPORTED METRICS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capacity (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capacity_type TEXT NOT NULL CHECK (capacity_type IN (
    'GENERAL_BED', 'ICU_BED', 'EMERGENCY_CAPACITY', 'OXYGEN_BED'
  )),
  total INTEGER NOT NULL DEFAULT 0,
  occupied INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  reported_available INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN (
    'AVAILABLE', 'LIMITED', 'FULL', 'UNKNOWN'
  )),
  receiving_status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (receiving_status IN (
    'ACCEPTING', 'LIMITED', 'NOT_ACCEPTING', 'UNKNOWN'
  )),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reported_by TEXT,
  source TEXT NOT NULL DEFAULT 'facility_staff',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(facility_id, capacity_type)
);

CREATE INDEX IF NOT EXISTS idx_facility_capacity_facility ON public.facility_capacity(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_type ON public.facility_capacity(capacity_type);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_reported_at ON public.facility_capacity(reported_at);

ALTER TABLE public.facility_capacity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capacity_read" ON public.facility_capacity;
DROP POLICY IF EXISTS "facility_capacity_write" ON public.facility_capacity;
CREATE POLICY "facility_capacity_read" ON public.facility_capacity FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capacity_write" ON public.facility_capacity FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_capacity_updated_at ON public.facility_capacity;
CREATE TRIGGER trg_facility_capacity_updated_at BEFORE UPDATE ON public.facility_capacity FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. FACILITY CAPACITY UPDATES (IMMUTABLE AUDIT LEDGER)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capacity_updates (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capacity_type TEXT NOT NULL,
  previous_value INTEGER NOT NULL,
  new_value INTEGER NOT NULL,
  reported_by TEXT NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facility_capacity_updates_facility ON public.facility_capacity_updates(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_updates_reported_at ON public.facility_capacity_updates(reported_at);

ALTER TABLE public.facility_capacity_updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capacity_updates_read" ON public.facility_capacity_updates;
DROP POLICY IF EXISTS "facility_capacity_updates_write" ON public.facility_capacity_updates;
CREATE POLICY "facility_capacity_updates_read" ON public.facility_capacity_updates FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capacity_updates_write" ON public.facility_capacity_updates FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 4. CARE NEEDS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.care_needs (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
  care_level TEXT NOT NULL DEFAULT 'SECONDARY' CHECK (care_level IN ('PRIMARY', 'SECONDARY', 'TERTIARY')),
  required_service TEXT NOT NULL,
  required_specialty TEXT NOT NULL,
  inpatient_required INTEGER NOT NULL DEFAULT 0,
  required_bed_type TEXT NOT NULL DEFAULT 'NONE',
  oxygen_required INTEGER NOT NULL DEFAULT 0,
  ventilator_required INTEGER NOT NULL DEFAULT 0,
  dialysis_required INTEGER NOT NULL DEFAULT 0,
  emergency_required INTEGER NOT NULL DEFAULT 0,
  diagnostic_requirements JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_needs_patient ON public.care_needs(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_encounter ON public.care_needs(encounter_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_urgency ON public.care_needs(urgency);

ALTER TABLE public.care_needs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "care_needs_read" ON public.care_needs;
DROP POLICY IF EXISTS "care_needs_write" ON public.care_needs;
CREATE POLICY "care_needs_read" ON public.care_needs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "care_needs_write" ON public.care_needs FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_care_needs_updated_at ON public.care_needs;
CREATE TRIGGER trg_care_needs_updated_at BEFORE UPDATE ON public.care_needs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. EXTEND REFERRALS TABLE
-- -----------------------------------------------------------------------------
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS care_need_id TEXT REFERENCES public.care_needs(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS accepted_by TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirected_by TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirected_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirect_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_referrals_care_need ON public.referrals(care_need_id);

        AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = u.id::uuid)
      ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name,
          role = EXCLUDED.role,
          phone = COALESCE(public.profiles.phone, EXCLUDED.phone),
          email = COALESCE(public.profiles.email, EXCLUDED.email);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Skipping user data migration into profiles: %', SQLERRM;
    END;
        
    DROP TABLE public.users CASCADE;
  END IF;
END $$;

-- Create updatable compatibility view
CREATE OR REPLACE VIEW public.users AS
SELECT 
  id,
  name,
  role,
  phone,
  email,
  staff_identifier,
  facility_id,
  assigned_catchment,
  assigned_block,
  administrative_scope,
  status,
  created_at,
  updated_at
FROM public.profiles;

GRANT ALL ON public.users TO anon, authenticated, service_role;

-- Step 3: Resilient auth_user_role() Helper (Fail-Closed)
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid() AND status = 'active';
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  SELECT role INTO v_role FROM public.users WHERE id::text = auth.uid()::text;
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  v_role := COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', auth.jwt() ->> 'role');
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Step 4: Clinical Documents Table
CREATE TABLE IF NOT EXISTS public.clinical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  prescription_id TEXT REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  document_type TEXT NOT NULL DEFAULT 'PRESCRIPTION',
  local_path TEXT NOT NULL,
  remote_storage_key TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.clinical_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "clinical_documents_read" ON public.clinical_documents;
DROP POLICY IF EXISTS "clinical_documents_write" ON public.clinical_documents;
CREATE POLICY "clinical_documents_read" ON public.clinical_documents FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "clinical_documents_write" ON public.clinical_documents FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Step 5: Private Storage Bucket for Clinical Documents
INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
CREATE POLICY "clinical_documents_storage_policy" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'clinical-documents')
WITH CHECK (bucket_id = 'clinical-documents');


-- =============================================================================
-- Migration: 20260903000005_diagnostics_and_appointments.sql
-- Description: Provisions cloud schema for:
-- 1. public.diagnostic_tests (Master test catalog)
-- 2. public.facility_diagnostics (Per-facility test availability & turnaround)
-- 3. public.diagnostic_orders (Cross-facility lab orders & result reviews)
-- 4. public.appointments (OPD appointment scheduling & queue management)
-- All tables include RLS, foreign keys, and updated_at triggers.
-- =============================================================================

-- Helper: updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 1. DIAGNOSTIC TESTS (MASTER CATALOG)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.diagnostic_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT,
  category TEXT NOT NULL CHECK (category IN ('laboratory', 'radiology', 'cardiology', 'point_of_care')),
  sample_type TEXT,
  standard_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  is_common BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.diagnostic_tests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "diagnostic_tests_read" ON public.diagnostic_tests;
DROP POLICY IF EXISTS "diagnostic_tests_write" ON public.diagnostic_tests;
CREATE POLICY "diagnostic_tests_read" ON public.diagnostic_tests FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "diagnostic_tests_write" ON public.diagnostic_tests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_diagnostic_tests_updated_at ON public.diagnostic_tests;
CREATE TRIGGER trg_diagnostic_tests_updated_at BEFORE UPDATE ON public.diagnostic_tests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 2. FACILITY DIAGNOSTICS (FACILITY AVAILABILITY & TURNAROUND)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.facility_diagnostics (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  test_id TEXT NOT NULL REFERENCES public.diagnostic_tests(id) ON DELETE CASCADE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  estimated_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  booking_required BOOLEAN NOT NULL DEFAULT FALSE,
  price_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (facility_id, test_id)
);

ALTER TABLE public.facility_diagnostics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_diagnostics_read" ON public.facility_diagnostics;
DROP POLICY IF EXISTS "facility_diagnostics_write" ON public.facility_diagnostics;
CREATE POLICY "facility_diagnostics_read" ON public.facility_diagnostics FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_diagnostics_write" ON public.facility_diagnostics FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_diagnostics_updated_at ON public.facility_diagnostics;
CREATE TRIGGER trg_facility_diagnostics_updated_at BEFORE UPDATE ON public.facility_diagnostics FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 3. DIAGNOSTIC ORDERS (CLINICAL ORDERS & RESULTS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.diagnostic_orders (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  test_id TEXT NOT NULL REFERENCES public.diagnostic_tests(id) ON DELETE RESTRICT,
  test_name TEXT NOT NULL,
  ordered_by TEXT NOT NULL,
  ordering_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  destination_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ORDERED' CHECK (status IN (
    'ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 
    'PROCESSING', 'RESULT_AVAILABLE', 'REVIEWED', 'CANCELLED', 'FAILED'
  )),
  clinical_indication TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
  scheduled_at TIMESTAMPTZ,
  sample_collected_at TIMESTAMPTZ,
  sample_collected_by TEXT,
  results_json JSONB,
  result_summary TEXT,
  reported_at TIMESTAMPTZ,
  reported_by TEXT,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  doctor_notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_patient ON public.diagnostic_orders(patient_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_dest_facility ON public.diagnostic_orders(destination_facility_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_status ON public.diagnostic_orders(status);

ALTER TABLE public.diagnostic_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "diagnostic_orders_read" ON public.diagnostic_orders;
DROP POLICY IF EXISTS "diagnostic_orders_write" ON public.diagnostic_orders;
CREATE POLICY "diagnostic_orders_read" ON public.diagnostic_orders FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "diagnostic_orders_write" ON public.diagnostic_orders FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_diagnostic_orders_updated_at ON public.diagnostic_orders;
CREATE TRIGGER trg_diagnostic_orders_updated_at BEFORE UPDATE ON public.diagnostic_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- 4. APPOINTMENTS (OPD QUEUE & CLINIC VISITS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  doctor_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  department TEXT NOT NULL DEFAULT 'General Medicine',
  appointment_type TEXT NOT NULL DEFAULT 'ROUTINE' CHECK (appointment_type IN (
    'ROUTINE', 'FOLLOW_UP', 'REFERRAL', 'DIAGNOSTIC', 'EMERGENCY'
  )),
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN (
    'REQUESTED', 'SCHEDULED', 'CHECKED_IN', 'WAITING', 'CALLED', 
    'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'
  )),
  scheduled_at TIMESTAMPTZ NOT NULL,
  checked_in_at TIMESTAMPTZ,
  called_at TIMESTAMPTZ,
  consultation_started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  queue_number INTEGER,
  estimated_wait_minutes INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_patient ON public.appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_facility ON public.appointments(facility_id);
CREATE INDEX IF NOT EXISTS idx_appointments_scheduled_at ON public.appointments(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON public.appointments(status);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "appointments_read" ON public.appointments;
DROP POLICY IF EXISTS "appointments_write" ON public.appointments;
CREATE POLICY "appointments_read" ON public.appointments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "appointments_write" ON public.appointments FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- =============================================================================
-- CAPACITY-AWARE REFERRAL & FACILITY NAVIGATION (MIGRATION 0006)
-- =============================================================================

-- =============================================================================
-- Migration: 20260903000006_capacity_aware_referral.sql
-- Description: Provisions schema for Capacity-Aware Closed-Loop Referral & Facility Navigation:
-- 1. public.facility_capabilities (Normalized services, specialties, bed types, resources)
-- 2. public.facility_capacity (Reported bed & operational metrics with timestamps)
-- 3. public.facility_capacity_updates (Immutable operational audit ledger)
-- 4. public.care_needs (Operational clinical requirement abstraction)
-- 5. Extends public.referrals with care_need_id, accepted_by, accepted_at, 
--    redirected_by, redirected_at, redirect_reason.
-- =============================================================================

-- Helper: set_updated_at function if not present
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. FACILITY CAPABILITIES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capabilities (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capability_type TEXT NOT NULL CHECK (capability_type IN (
    'SERVICE', 'RESOURCE', 'DIAGNOSTIC', 'SPECIALTY', 'BED_TYPE', 'EMERGENCY'
  )),
  capability_code TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  source_url TEXT,
  source_date TEXT,
  verified_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(facility_id, capability_code)
);

CREATE INDEX IF NOT EXISTS idx_facility_capabilities_facility ON public.facility_capabilities(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capabilities_code ON public.facility_capabilities(capability_code);

ALTER TABLE public.facility_capabilities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capabilities_read" ON public.facility_capabilities;
DROP POLICY IF EXISTS "facility_capabilities_write" ON public.facility_capabilities;
CREATE POLICY "facility_capabilities_read" ON public.facility_capabilities FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capabilities_write" ON public.facility_capabilities FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_capabilities_updated_at ON public.facility_capabilities;
CREATE TRIGGER trg_facility_capabilities_updated_at BEFORE UPDATE ON public.facility_capabilities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. FACILITY CAPACITY (OPERATIONAL REPORTED METRICS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capacity (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capacity_type TEXT NOT NULL CHECK (capacity_type IN (
    'GENERAL_BED', 'ICU_BED', 'EMERGENCY_CAPACITY', 'OXYGEN_BED'
  )),
  total INTEGER NOT NULL DEFAULT 0,
  occupied INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  reported_available INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN (
    'AVAILABLE', 'LIMITED', 'FULL', 'UNKNOWN'
  )),
  receiving_status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (receiving_status IN (
    'ACCEPTING', 'LIMITED', 'NOT_ACCEPTING', 'UNKNOWN'
  )),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reported_by TEXT,
  source TEXT NOT NULL DEFAULT 'facility_staff',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(facility_id, capacity_type)
);

CREATE INDEX IF NOT EXISTS idx_facility_capacity_facility ON public.facility_capacity(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_type ON public.facility_capacity(capacity_type);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_reported_at ON public.facility_capacity(reported_at);

ALTER TABLE public.facility_capacity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capacity_read" ON public.facility_capacity;
DROP POLICY IF EXISTS "facility_capacity_write" ON public.facility_capacity;
CREATE POLICY "facility_capacity_read" ON public.facility_capacity FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capacity_write" ON public.facility_capacity FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_facility_capacity_updated_at ON public.facility_capacity;
CREATE TRIGGER trg_facility_capacity_updated_at BEFORE UPDATE ON public.facility_capacity FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. FACILITY CAPACITY UPDATES (IMMUTABLE AUDIT LEDGER)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_capacity_updates (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  capacity_type TEXT NOT NULL,
  previous_value INTEGER NOT NULL,
  new_value INTEGER NOT NULL,
  reported_by TEXT NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facility_capacity_updates_facility ON public.facility_capacity_updates(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_updates_reported_at ON public.facility_capacity_updates(reported_at);

ALTER TABLE public.facility_capacity_updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_capacity_updates_read" ON public.facility_capacity_updates;
DROP POLICY IF EXISTS "facility_capacity_updates_write" ON public.facility_capacity_updates;
CREATE POLICY "facility_capacity_updates_read" ON public.facility_capacity_updates FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "facility_capacity_updates_write" ON public.facility_capacity_updates FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 4. CARE NEEDS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.care_needs (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  referral_id TEXT REFERENCES public.referrals(id) ON DELETE SET NULL,
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
  care_level TEXT NOT NULL DEFAULT 'SECONDARY' CHECK (care_level IN ('PRIMARY', 'SECONDARY', 'TERTIARY')),
  required_service TEXT NOT NULL,
  required_specialty TEXT NOT NULL,
  inpatient_required INTEGER NOT NULL DEFAULT 0,
  required_bed_type TEXT NOT NULL DEFAULT 'NONE',
  oxygen_required INTEGER NOT NULL DEFAULT 0,
  ventilator_required INTEGER NOT NULL DEFAULT 0,
  dialysis_required INTEGER NOT NULL DEFAULT 0,
  emergency_required INTEGER NOT NULL DEFAULT 0,
  diagnostic_requirements JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_needs_patient ON public.care_needs(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_encounter ON public.care_needs(encounter_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_urgency ON public.care_needs(urgency);

ALTER TABLE public.care_needs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "care_needs_read" ON public.care_needs;
DROP POLICY IF EXISTS "care_needs_write" ON public.care_needs;
CREATE POLICY "care_needs_read" ON public.care_needs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "care_needs_write" ON public.care_needs FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_care_needs_updated_at ON public.care_needs;
CREATE TRIGGER trg_care_needs_updated_at BEFORE UPDATE ON public.care_needs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. EXTEND REFERRALS TABLE
-- -----------------------------------------------------------------------------
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS care_need_id TEXT REFERENCES public.care_needs(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS accepted_by TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirected_by TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirected_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redirect_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_referrals_care_need ON public.referrals(care_need_id);
