-- Migration: Diagnostic Report Attachments & Verification Parity
-- Date: 2026-09-05

-- A. Ensure public.care_episodes exists
CREATE TABLE IF NOT EXISTS public.care_episodes (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESOLVED', 'CLOSED', 'CANCELLED')),
  severity TEXT NOT NULL DEFAULT 'ROUTINE' CHECK (severity IN ('ROUTINE', 'MODERATE', 'HIGH', 'EMERGENCY')),
  care_program TEXT NOT NULL DEFAULT 'GENERAL' CHECK (care_program IN ('GENERAL', 'MATERNAL', 'CHILD', 'NCD', 'INFECTIOUS_DISEASE')),
  primary_care_need TEXT,
  access_barriers JSONB DEFAULT '[]'::jsonb,
  current_blocker TEXT NOT NULL DEFAULT 'WAITING_FOR_PATIENT',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_episodes_patient ON public.care_episodes(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_episodes_status ON public.care_episodes(status);
CREATE INDEX IF NOT EXISTS idx_care_episodes_program ON public.care_episodes(care_program);

ALTER TABLE public.care_episodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "care_episodes_read" ON public.care_episodes;
DROP POLICY IF EXISTS "care_episodes_write" ON public.care_episodes;
CREATE POLICY "care_episodes_read" ON public.care_episodes FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "care_episodes_write" ON public.care_episodes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_care_episodes_updated_at ON public.care_episodes;
CREATE TRIGGER trg_care_episodes_updated_at BEFORE UPDATE ON public.care_episodes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- B. Extend public.clinical_documents
ALTER TABLE public.clinical_documents
  ADD COLUMN IF NOT EXISTS diagnostic_order_id TEXT REFERENCES public.diagnostic_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS uploaded_role TEXT NOT NULL DEFAULT 'PATIENT',
  ADD COLUMN IF NOT EXISTS report_date TEXT,
  ADD COLUMN IF NOT EXISTS source_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_facility_name TEXT,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
  ADD COLUMN IF NOT EXISTS attachment_group_id TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- Make encounter_id nullable if it had a NOT NULL constraint
ALTER TABLE public.clinical_documents ALTER COLUMN encounter_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clinical_documents_diag ON public.clinical_documents(diagnostic_order_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_ep ON public.clinical_documents(care_episode_id);

-- C. Extend public.diagnostic_orders
ALTER TABLE public.diagnostic_orders
  ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS verified_by TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS result_source TEXT;

-- Update status check constraint to include all canonical statuses
ALTER TABLE public.diagnostic_orders DROP CONSTRAINT IF EXISTS diagnostic_orders_status_check;
ALTER TABLE public.diagnostic_orders ADD CONSTRAINT diagnostic_orders_status_check CHECK (status IN (
  'ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 
  'PROCESSING', 'RESULT_AVAILABLE', 'VERIFIED', 'REVIEWED', 
  'ACTIONED', 'CANCELLED', 'FAILED', 'UNABLE_TO_COMPLETE'
));
