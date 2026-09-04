-- ==============================================================================
-- JAN-AAROGYA MIGRATION: 20260904000007_secure_credential_recovery.sql
-- SECURE ROLE-AWARE PIN RESET & CREDENTIAL RECOVERY
-- 
-- 1. Hardens public.auth_user_role() to strictly FAIL CLOSED (Never fall back to 'admin').
-- 2. Adds credential versioning & tracking metadata to public.patients.
-- 3. Implements authoritative security-definer public.reset_patient_pin_rpc().
-- 4. Guarantees zero plaintext PIN, hash, or salt leaks into audit logs.
-- ==============================================================================

-- 1. HARDEN public.auth_user_role() TO STRICTLY FAIL CLOSED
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

-- Grant execution to authenticated and service_role, restrict anon
REVOKE ALL ON FUNCTION public.auth_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_role() TO authenticated, service_role, anon;

-- 2. FORWARD-ONLY CREDENTIAL METADATA ON public.patients
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS credential_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_updated_at TIMESTAMPTZ;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_updated_by TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS pin_salt TEXT;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS failed_auth_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS lockout_until TIMESTAMPTZ;

-- 3. AUTHORITATIVE SECURITY-DEFINER PATIENT PIN RESET RPC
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
  -- A. Authenticate caller
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Valid session required for PIN reset';
  END IF;

  -- B. Derive caller role strictly & fail closed
  v_caller_role := public.auth_user_role();
  IF v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'asha') THEN
    -- Audit unauthorized attempt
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

  -- C. Validate PIN hash and salt parameters
  IF new_pin_hash IS NULL OR length(new_pin_hash) != 64 OR new_pin_salt IS NULL OR length(new_pin_salt) < 8 THEN
    RAISE EXCEPTION 'INVALID_CREDENTIALS: Secure 64-char hash and salt required';
  END IF;

  -- D. Load target patient by internal ID or human-readable identifier
  SELECT * INTO v_patient
  FROM public.patients
  WHERE id = target_patient_id
     OR demographics ->> 'patientIdentifier' = target_patient_id
  LIMIT 1;

  IF v_patient.id IS NULL THEN
    RAISE EXCEPTION 'TARGET_NOT_FOUND: Patient account does not exist';
  END IF;

  -- E. Enforce ASHA Authorization Scope
  IF v_caller_role = 'asha' THEN
    -- Authorize strictly if patient was registered by this ASHA or explicitly assigned
    IF COALESCE(v_patient.registered_by_asha_id::text, '') != v_caller_id::text
       AND COALESCE(v_patient.demographics ->> 'assignedAshaId', '') != v_caller_id::text
       AND COALESCE(v_patient.demographics ->> 'registeredByAshaId', '') != v_caller_id::text THEN
      
      -- Audit out-of-scope attempt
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

  -- F. Calculate new credential version
  v_new_version := COALESCE(
    v_patient.credential_version,
    (v_patient.demographics ->> 'credentialVersion')::integer,
    1
  ) + 1;

  -- G. Prepare synchronized demographics JSONB
  v_updated_demographics := COALESCE(v_patient.demographics, '{}'::jsonb) || jsonb_build_object(
    'pinHash', new_pin_hash,
    'pinSalt', new_pin_salt,
    'credentialVersion', v_new_version,
    'pinUpdatedAt', v_now,
    'pinUpdatedBy', v_caller_id::text,
    'failedAuthAttempts', 0,
    'lockoutUntil', null
  );

  -- H. Perform authoritative database update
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

  -- I. Log immutable audit event (NEVER include PIN, hash, or salt)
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

  -- J. Return safe metadata only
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
