-- Migration: Diagnostic Report Attachments & Verification Parity
-- Date: 2026-09-05

-- 1. Extend public.clinical_documents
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

-- 2. Extend public.diagnostic_orders
ALTER TABLE public.diagnostic_orders
  ADD COLUMN IF NOT EXISTS verified_by TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS result_source TEXT;
