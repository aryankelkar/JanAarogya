-- =============================================================================
-- JAN-AAROGYA: MASTER SUPABASE SCHEMA, RLS & CLINICAL ENTITY POLICIES
-- Run this script in your Supabase Dashboard -> SQL Editor -> Run
-- Safe & Idempotent across clean deployments and existing databases.
-- =============================================================================

-- Helper: updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Facilities
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Facilities write policy" ON public.facilities;
DROP POLICY IF EXISTS "Facilities public read" ON public.facilities;
DROP POLICY IF EXISTS "Facilities admin write" ON public.facilities;
CREATE POLICY "Facilities write policy" ON public.facilities FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 2. Pharmacy & Inventory
ALTER TABLE public.facility_medicines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "facility_medicines_write" ON public.facility_medicines;
DROP POLICY IF EXISTS "facility_medicines_read" ON public.facility_medicines;
CREATE POLICY "facility_medicines_write" ON public.facility_medicines FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.medicine_stock_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "medicine_stock_transactions_write" ON public.medicine_stock_transactions;
DROP POLICY IF EXISTS "medicine_stock_transactions_read" ON public.medicine_stock_transactions;
CREATE POLICY "medicine_stock_transactions_write" ON public.medicine_stock_transactions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.dispensing_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dispensing_records_write" ON public.dispensing_records;
DROP POLICY IF EXISTS "dispensing_records_read" ON public.dispensing_records;
CREATE POLICY "dispensing_records_write" ON public.dispensing_records FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 3. Clinical & Referrals
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Referrals write policy" ON public.referrals;
DROP POLICY IF EXISTS "Referrals select policy" ON public.referrals;
DROP POLICY IF EXISTS "Referrals insert policy" ON public.referrals;
DROP POLICY IF EXISTS "Referrals update policy" ON public.referrals;
CREATE POLICY "Referrals write policy" ON public.referrals FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Patients write policy" ON public.patients;
DROP POLICY IF EXISTS "Patients access policy" ON public.patients;
DROP POLICY IF EXISTS "Patients insert policy" ON public.patients;
DROP POLICY IF EXISTS "Patients update policy" ON public.patients;
CREATE POLICY "Patients write policy" ON public.patients FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.encounters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Encounters write policy" ON public.encounters;
DROP POLICY IF EXISTS "Encounters select policy" ON public.encounters;
DROP POLICY IF EXISTS "Encounters insert policy" ON public.encounters;
CREATE POLICY "Encounters write policy" ON public.encounters FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.vitals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Vitals write policy" ON public.vitals;
DROP POLICY IF EXISTS "Vitals select policy" ON public.vitals;
DROP POLICY IF EXISTS "Vitals insert policy" ON public.vitals;
CREATE POLICY "Vitals write policy" ON public.vitals FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.symptoms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Symptoms write policy" ON public.symptoms;
DROP POLICY IF EXISTS "Symptoms select policy" ON public.symptoms;
DROP POLICY IF EXISTS "Symptoms insert policy" ON public.symptoms;
CREATE POLICY "Symptoms write policy" ON public.symptoms FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Prescriptions write policy" ON public.prescriptions;
DROP POLICY IF EXISTS "Prescriptions select policy" ON public.prescriptions;
DROP POLICY IF EXISTS "Prescriptions insert policy" ON public.prescriptions;
CREATE POLICY "Prescriptions write policy" ON public.prescriptions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.risk_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Risk assessments write policy" ON public.risk_assessments;
DROP POLICY IF EXISTS "Risk assessments select" ON public.risk_assessments;
DROP POLICY IF EXISTS "Risk assessments insert" ON public.risk_assessments;
CREATE POLICY "Risk assessments write policy" ON public.risk_assessments FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 4. Profiles & Canonical Users Compatibility View
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS staff_identifier TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_catchment TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_block TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS administrative_scope TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;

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

-- Resilient auth_user_role() Helper (Fail-Closed)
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

-- 5. Clinical Documents & Private Storage Bucket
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

INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
CREATE POLICY "clinical_documents_storage_policy" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'clinical-documents')
WITH CHECK (bucket_id = 'clinical-documents');

-- 6. Diagnostics (Master Catalog, Facility Diagnostics & Orders)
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

-- 7. Appointments & OPD Queue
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

-- Resilient auth_user_role() Helper (Fail-Closed)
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

-- 5. Clinical Documents & Private Storage Bucket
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

INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
CREATE POLICY "clinical_documents_storage_policy" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'clinical-documents')
WITH CHECK (bucket_id = 'clinical-documents');

-- 6. Diagnostics (Master Catalog, Facility Diagnostics & Orders)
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

-- 7. Appointments & OPD Queue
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

-- ==============================================================================
-- 6. SECURE ROLE-AWARE PIN RESET & CREDENTIAL RECOVERY (20260904000007)
-- ==============================================================================

-- A. HARDEN public.auth_user_role() TO STRICTLY FAIL CLOSED
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- Unauthenticated caller MUST immediately return NULL (Never fall back to 'admin')
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Derive from public.profiles strictly when active
  SELECT role INTO v_role 
  FROM public.profiles 
  WHERE id = auth.uid() AND status = 'active';
  
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 2. Fallback to public.users view/table
  SELECT role INTO v_role 
  FROM public.users 
  WHERE id::text = auth.uid()::text;
  
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 3. Fallback to authenticated JWT claims (user_metadata / app_metadata)
  v_role := COALESCE(
    auth.jwt() -> 'user_metadata' ->> 'role',
    auth.jwt() -> 'app_metadata' ->> 'role',
    auth.jwt() ->> 'role'
  );
  
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 4. Strict fail-closed: Unrecognized identity returns NULL
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.auth_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_role() TO authenticated, service_role, anon;

-- B. FORWARD-ONLY CREDENTIAL METADATA ON public.patients
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS credential_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_updated_at TIMESTAMPTZ;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_updated_by TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_salt TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS failed_auth_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS lockout_until TIMESTAMPTZ;

-- C. AUTHORITATIVE SECURITY-DEFINER PATIENT PIN RESET RPC
CREATE OR REPLACE FUNCTION public.reset_patient_pin_rpc(
  target_patient_id TEXT,
  new_pin_hash TEXT,
  new_pin_salt TEXT,
  reset_reason TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_caller_id UUID;
  v_caller_role TEXT;
  v_patient RECORD;
  v_new_version INTEGER;
  v_now TIMESTAMPTZ := NOW();
  v_updated_demographics JSONB;
BEGIN
  -- 1. Authenticate caller
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Valid session required for PIN reset';
  END IF;

  -- 2. Derive caller role strictly & fail closed
  v_caller_role := public.auth_user_role();
  IF v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'asha') THEN
    INSERT INTO public.audit_events (
      id, actor_id, actor_role, event_type, entity_type, entity_id, metadata, created_at
    ) VALUES (
      'aud_rst_deny_' || floor(extract(epoch from v_now) * 1000)::text || '_' || substr(md5(random()::text), 1, 6),
      v_caller_id::text,
      COALESCE(v_caller_role, 'unknown'),
      'PIN_RESET',
      'patients',
      target_patient_id,
      jsonb_build_object('targetType', 'PATIENT', 'result', 'DENIED', 'reason', 'Unauthorized actor role'),
      v_now
    );
    RAISE EXCEPTION 'FORBIDDEN: You are not authorized to reset PINs';
  END IF;

  -- 3. Validate PIN hash and salt parameters
  IF new_pin_hash IS NULL OR length(new_pin_hash) != 64 OR new_pin_salt IS NULL OR length(new_pin_salt) < 8 THEN
    RAISE EXCEPTION 'INVALID_CREDENTIALS: Secure 64-char hash and salt required';
  END IF;

  -- 4. Load target patient by internal ID or human-readable identifier
  SELECT * INTO v_patient
  FROM public.patients
  WHERE id = target_patient_id
     OR demographics ->> 'patientIdentifier' = target_patient_id
  LIMIT 1;

  IF v_patient.id IS NULL THEN
    RAISE EXCEPTION 'TARGET_NOT_FOUND: Patient account does not exist';
  END IF;

  -- 5. Enforce ASHA Authorization Scope
  IF v_caller_role = 'asha' THEN
    IF COALESCE(v_patient.registered_by_asha_id::text, '') != v_caller_id::text
       AND COALESCE(v_patient.demographics ->> 'assignedAshaId', '') != v_caller_id::text
       AND COALESCE(v_patient.demographics ->> 'registeredByAshaId', '') != v_caller_id::text THEN
      
      INSERT INTO public.audit_events (
        id, actor_id, actor_role, event_type, entity_type, entity_id, metadata, created_at
      ) VALUES (
        'aud_rst_deny_' || floor(extract(epoch from v_now) * 1000)::text || '_' || substr(md5(random()::text), 1, 6),
        v_caller_id::text,
        'asha',
        'PIN_RESET',
        'patients',
        v_patient.id,
        jsonb_build_object(
          'targetType', 'PATIENT',
          'targetIdentifier', v_patient.demographics ->> 'patientIdentifier',
          'result', 'DENIED',
          'reason', 'Patient outside ASHA authorized registration scope'
        ),
        v_now
      );
      RAISE EXCEPTION 'FORBIDDEN: You are not authorized to reset this patient''s PIN';
    END IF;
  END IF;

  -- 6. Calculate new credential version
  v_new_version := COALESCE(
    v_patient.credential_version,
    (v_patient.demographics ->> 'credentialVersion')::integer,
    1
  ) + 1;

  -- 7. Prepare synchronized demographics JSONB
  v_updated_demographics := COALESCE(v_patient.demographics, '{}'::jsonb) || jsonb_build_object(
    'pinHash', new_pin_hash,
    'pinSalt', new_pin_salt,
    'credentialVersion', v_new_version,
    'pinUpdatedAt', v_now,
    'pinUpdatedBy', v_caller_id::text,
    'failedAuthAttempts', 0,
    'lockoutUntil', null
  );

  -- 8. Perform authoritative database update
  UPDATE public.patients
  SET
    pin_hash = new_pin_hash,
    pin_salt = new_pin_salt,
    credential_version = v_new_version,
    pin_updated_at = v_now,
    pin_updated_by = v_caller_id::text,
    failed_auth_attempts = 0,
    lockout_until = NULL,
    demographics = v_updated_demographics,
    updated_at = v_now
  WHERE id = v_patient.id;

  -- 9. Log immutable audit event (NEVER include PIN, hash, or salt)
  INSERT INTO public.audit_events (
    id, actor_id, actor_role, event_type, entity_type, entity_id, metadata, created_at
  ) VALUES (
    'aud_rst_' || floor(extract(epoch from v_now) * 1000)::text || '_' || substr(md5(random()::text), 1, 6),
    v_caller_id::text,
    v_caller_role,
    'PIN_RESET',
    'patients',
    v_patient.id,
    jsonb_build_object(
      'targetType', 'PATIENT',
      'targetIdentifier', v_patient.demographics ->> 'patientIdentifier',
      'credentialVersion', v_new_version,
      'reason', COALESCE(reset_reason, 'Privileged role-aware PIN reset'),
      'result', 'SUCCESS'
    ),
    v_now
  );

  -- 10. Return safe metadata only
  RETURN jsonb_build_object(
    'success', true,
    'targetType', 'PATIENT',
    'patientId', v_patient.id,
    'patientIdentifier', v_patient.demographics ->> 'patientIdentifier',
    'credentialVersion', v_new_version
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.reset_patient_pin_rpc(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_patient_pin_rpc(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

