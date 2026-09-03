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
