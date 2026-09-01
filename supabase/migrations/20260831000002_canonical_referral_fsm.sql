-- =============================================================================
-- JAN-AAROGYA MIGRATION: 20260831000002_canonical_referral_fsm.sql
-- CANONICAL REFERRAL FINITE STATE MACHINE & AUTHORIZED DOCTOR INTAKE/ROUTING RLS
-- =============================================================================

-- 0. Ensure required columns exist on public.referrals
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS from_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS to_facility_id TEXT REFERENCES public.facilities(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS status_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

-- 1. Helper Security Functions (Required for RLS policies)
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

  SELECT role, facility_id, assigned_catchment
  INTO v_role, v_facility_id, v_catchment
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'admin' THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'doctor' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = target_patient_id
        AND (
          p.primary_facility_id = v_facility_id
          OR EXISTS (
            SELECT 1 FROM public.referrals r
            WHERE r.patient_id = target_patient_id
              AND (r.to_facility_id = v_facility_id OR r.from_facility_id = v_facility_id OR r.to_facility_id IS NULL)
          )
        )
    );
  END IF;

  IF v_role = 'asha' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = target_patient_id
        AND (
          p.registered_by_asha_id = v_user_id::TEXT
          OR p.assigned_asha_id = v_user_id::TEXT
          OR p.village = v_catchment
        )
    );
  END IF;

  IF v_role = 'patient' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.account_patients ap
      WHERE ap.account_id = v_user_id
        AND ap.patient_id = target_patient_id
    ) OR target_patient_id = v_user_id::TEXT;
  END IF;

  RETURN FALSE;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 2. Ensure referral status constraint and trigger support all canonical transitions
CREATE OR REPLACE FUNCTION public.validate_referral_transition()
RETURNS TRIGGER AS $$
DECLARE
  old_st TEXT;
  new_st TEXT;
BEGIN
  old_st := OLD.status;
  new_st := NEW.status;

  -- No-op if status hasn't changed
  IF old_st = new_st THEN
    RETURN NEW;
  END IF;

  -- Canonical transitions:
  -- Created -> Routed, Accepted, Patient Reached, In Consultation, Cancelled
  IF old_st = 'Created' AND new_st IN ('Routed', 'Accepted', 'Patient Reached', 'In Consultation', 'Cancelled') THEN
    RETURN NEW;
  -- Routed -> Accepted, Patient Reached, In Consultation, Rejected, Cancelled
  ELSIF old_st = 'Routed' AND new_st IN ('Accepted', 'Patient Reached', 'In Consultation', 'Rejected', 'Cancelled') THEN
    RETURN NEW;
  -- Accepted -> Patient Reached, In Consultation, Cancelled
  ELSIF old_st = 'Accepted' AND new_st IN ('Patient Reached', 'In Consultation', 'Cancelled') THEN
    RETURN NEW;
  -- Patient Reached -> In Consultation, Cancelled
  ELSIF old_st = 'Patient Reached' AND new_st IN ('In Consultation', 'Cancelled') THEN
    RETURN NEW;
  -- In Consultation -> Consultation Completed, Consulted, Treatment Recorded, Treatment, Follow-up, Completed
  ELSIF old_st = 'In Consultation' AND new_st IN ('Consultation Completed', 'Consulted', 'Treatment Recorded', 'Treatment', 'Follow-up', 'Completed') THEN
    RETURN NEW;
  -- Consultation Completed / Consulted -> Treatment Recorded, Treatment, Follow-up, Completed
  ELSIF old_st IN ('Consultation Completed', 'Consulted') AND new_st IN ('Treatment Recorded', 'Treatment', 'Follow-up', 'Completed') THEN
    RETURN NEW;
  -- Treatment Recorded / Treatment -> Follow-up, Completed
  ELSIF old_st IN ('Treatment Recorded', 'Treatment') AND new_st IN ('Follow-up', 'Completed') THEN
    RETURN NEW;
  -- Follow-up -> Completed, In Consultation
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

-- 3. Update Referrals RLS Policies to allow Doctors to route unrouted referrals or intake patients at their facility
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
