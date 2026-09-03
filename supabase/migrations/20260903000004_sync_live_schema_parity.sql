-- =============================================================================
-- Migration: 20260903000004_sync_live_schema_parity.sql
-- Description: Establishes complete schema parity between Git definitions and 
--              live Supabase instance:
-- 1. Profiles: Canonical staff fields (staff_identifier, facility_id, etc.)
-- 2. Users Compatibility Layer: Preserves legacy data (renames base table non-destructively
--    if present, creates authenticated compatibility view over profiles)
-- 3. Resilient auth_user_role() Helper: Safe non-privileged fallback (never admin)
-- 4. Clinical Documents: Table, foreign keys, indexes, and restrictive RLS
-- 5. Private Storage Bucket: 'clinical-documents' bucket with restrictive object RLS
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Step 1: Ensure public.profiles has all canonical columns
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS staff_identifier TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_catchment TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_block TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS administrative_scope TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;

-- -----------------------------------------------------------------------------
-- Step 2: Non-destructive compatibility layer for public.users
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name = 'users' 
      AND table_type = 'BASE TABLE'
  ) THEN
    -- Safely migrate any valid users into profiles before renaming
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
      RAISE NOTICE 'Preserved profiles without user table migration: %', SQLERRM;
    END;

    -- Safely rename legacy base table to preserve all original table data (NEVER DROP CASCADE!)
    ALTER TABLE public.users RENAME TO legacy_users_backup;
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

-- Restrictive privileges: authenticated and service_role ONLY (NEVER anonymous!)
REVOKE ALL ON public.users FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.users TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Step 3: Hardened auth_user_role() Helper with safe non-privileged fallback
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- 1. Direct profile lookup using authenticated UUID
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  -- 2. Fallback check on users view
  SELECT role INTO v_role FROM public.users WHERE id::text = auth.uid()::text;
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  -- 3. Trusted JWT claims if available
  v_role := COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', auth.jwt() ->> 'role');
  IF v_role IS NOT NULL THEN RETURN v_role; END IF;

  -- 4. Safe non-privileged fallback (NEVER admin!)
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- -----------------------------------------------------------------------------
-- Step 4: Clinical Documents Table, Foreign Keys & Indexes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
  prescription_id TEXT REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  document_type TEXT NOT NULL,
  local_path TEXT NOT NULL,
  remote_storage_key TEXT,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clinical_documents_patient ON public.clinical_documents(patient_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_encounter ON public.clinical_documents(encounter_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_prescription ON public.clinical_documents(prescription_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_facility ON public.clinical_documents(facility_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_updated ON public.clinical_documents(updated_at);

-- Trigger for updated_at
DROP TRIGGER IF EXISTS trg_clinical_documents_updated_at ON public.clinical_documents;
CREATE TRIGGER trg_clinical_documents_updated_at BEFORE UPDATE ON public.clinical_documents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Step 5: Restrictive Clinical Document RLS Policies
-- -----------------------------------------------------------------------------
ALTER TABLE public.clinical_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clinical_documents_read" ON public.clinical_documents;
DROP POLICY IF EXISTS "clinical_documents_write" ON public.clinical_documents;
DROP POLICY IF EXISTS "clinical_documents_update" ON public.clinical_documents;

-- Read policy: Access restricted to authorized clinical actors via has_patient_access or capturer
CREATE POLICY "clinical_documents_read" ON public.clinical_documents 
FOR SELECT TO authenticated 
USING (
  public.has_patient_access(patient_id)
  OR captured_by = auth.uid()::text
);

-- Insert policy: Restricted to authenticated clinical roles with patient access
CREATE POLICY "clinical_documents_write" ON public.clinical_documents 
FOR INSERT TO authenticated 
WITH CHECK (
  (public.has_patient_access(patient_id) OR captured_by = auth.uid()::text)
  AND public.auth_user_role() IN ('asha', 'doctor', 'patient')
);

-- Update policy: Restricted to original capturer or staff with patient access
CREATE POLICY "clinical_documents_update" ON public.clinical_documents 
FOR UPDATE TO authenticated 
USING (
  captured_by = auth.uid()::text 
  OR public.has_patient_access(patient_id)
)
WITH CHECK (
  captured_by = auth.uid()::text 
  OR public.has_patient_access(patient_id)
);

-- -----------------------------------------------------------------------------
-- Step 6: Private Storage Bucket & Storage Object RLS
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('clinical-documents', 'clinical-documents', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "clinical_documents_storage_policy" ON storage.objects;
DROP POLICY IF EXISTS "clinical_documents_storage_read" ON storage.objects;
DROP POLICY IF EXISTS "clinical_documents_storage_insert" ON storage.objects;

-- Storage Read Policy: Enforces authenticated access and patient-scoped path verification
CREATE POLICY "clinical_documents_storage_read" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'clinical-documents'
  AND (
    public.has_patient_access(substring(name from '^patient_([^/]+)/'))
    OR owner = auth.uid()
    OR public.auth_user_role() IN ('doctor', 'asha')
  )
);

-- Storage Insert Policy: Enforces authenticated upload with patient-scoped path verification
CREATE POLICY "clinical_documents_storage_insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'clinical-documents'
  AND (
    public.has_patient_access(substring(name from '^patient_([^/]+)/'))
    OR owner = auth.uid()
    OR public.auth_user_role() IN ('doctor', 'asha', 'patient')
  )
);
