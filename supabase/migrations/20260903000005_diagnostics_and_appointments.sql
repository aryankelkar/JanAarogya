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
  doctor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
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

-- Idempotent type alignment and foreign key enforcement if table was created in earlier attempt
DO $$
BEGIN
  -- If table exists with doctor_id as text, safely alter to UUID
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' 
      AND table_name = 'appointments' 
      AND column_name = 'doctor_id'
      AND data_type = 'text'
  ) THEN
    ALTER TABLE public.appointments ALTER COLUMN doctor_id TYPE UUID USING (
      CASE 
        WHEN doctor_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' 
        THEN doctor_id::uuid 
        ELSE NULL 
      END
    );
  END IF;

  -- Ensure foreign key constraint exists
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public'
      AND table_name = 'appointments'
      AND constraint_name = 'appointments_doctor_id_fkey'
  ) THEN
    ALTER TABLE public.appointments 
      ADD CONSTRAINT appointments_doctor_id_fkey 
      FOREIGN KEY (doctor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_appointments_patient ON public.appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_facility ON public.appointments(facility_id);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON public.appointments(doctor_id);
CREATE INDEX IF NOT EXISTS idx_appointments_scheduled_at ON public.appointments(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON public.appointments(status);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "appointments_read" ON public.appointments;
DROP POLICY IF EXISTS "appointments_write" ON public.appointments;
CREATE POLICY "appointments_read" ON public.appointments FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "appointments_write" ON public.appointments FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
