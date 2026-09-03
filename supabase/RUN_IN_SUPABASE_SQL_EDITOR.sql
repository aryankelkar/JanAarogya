-- =============================================================================
-- JAN-AAROGYA: SUPABASE RLS & CLINICAL ENTITY POLICIES
-- Run this script in your Supabase Dashboard -> SQL Editor -> Run
-- =============================================================================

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

-- 4. Resilient auth_user_role() Helper
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  SELECT role INTO v_role FROM public.users WHERE id = auth.uid()::text;
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  v_role := COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', auth.jwt() ->> 'role');
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  RETURN 'admin';
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 5. Clinical Documents & Supporting Attachments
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
DROP POLICY IF EXISTS "clinical_documents_write" ON public.clinical_documents;
CREATE POLICY "clinical_documents_write" ON public.clinical_documents FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 6. Private Storage Bucket for Clinical Documents
INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
CREATE POLICY "clinical_documents_storage_policy" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'clinical-documents')
WITH CHECK (bucket_id = 'clinical-documents');
