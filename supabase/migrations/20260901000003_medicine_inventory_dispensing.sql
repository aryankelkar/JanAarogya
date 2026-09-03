-- =============================================================================
-- Migration: 20260901000003_medicine_inventory_dispensing.sql
-- Master Medicine Catalog, Facility Stock, Stock Transactions Ledger,
-- Dispensing Records, Chemist Role, Atomic Dispensing RPC & RLS Policies.
-- Aligned with PRD.md, Architecture.md §4, §5, §7, §8 and Decisions.md
-- =============================================================================

-- 1. Ensure 'chemist' value exists in user_role enum
DO $$ BEGIN
  ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'chemist';
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 2. Master Medicines Catalogue (Global / Canonical)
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

-- 3. Facility Medicine Inventory (Physical stock per healthcare facility)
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

-- 4. Medicine Stock Transactions Ledger (Auditable stock movements)
CREATE TABLE IF NOT EXISTS public.medicine_stock_transactions (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'RECEIPT', 'DISPENSE', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED', 'TRANSFER_IN', 'TRANSFER_OUT'
  )),
  quantity INTEGER NOT NULL, -- positive for receipts/adjustments+, negative for dispensations
  quantity_before INTEGER NOT NULL CHECK (quantity_before >= 0),
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  reference_id TEXT, -- e.g. dispensing_id, prescription_id, po_number
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  device_id TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Pharmacy Dispensing Records (Prescription fulfillment tracking)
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

-- 6. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_facility_medicines_fac_med ON public.facility_medicines(facility_id, medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_tx_facility ON public.medicine_stock_transactions(facility_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_tx_medicine ON public.medicine_stock_transactions(medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_tx_idempotency ON public.medicine_stock_transactions(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_dispensing_rx ON public.dispensing_records(prescription_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_patient ON public.dispensing_records(patient_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_facility ON public.dispensing_records(facility_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_idempotency ON public.dispensing_records(idempotency_key);

-- 7. Seed Baseline Essential Medicines
INSERT INTO public.medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
VALUES
  ('med_pcm_500', 'Paracetamol', 'Crocin / Calpol', '500 mg', 'tablet', 'Analgesic / Antipyretic', 'Analgesic', TRUE),
  ('med_amlo_5', 'Amlodipine', 'Norvasc / Amlong', '5 mg', 'tablet', 'Antihypertensive', 'Calcium Channel Blocker', TRUE),
  ('med_metf_500', 'Metformin', 'Glycomet', '500 mg', 'tablet', 'Antidiabetic', 'Biguanide', TRUE),
  ('med_amox_500', 'Amoxicillin', 'Novamox / Mox', '500 mg', 'tablet', 'Antibiotic', 'Penicillin', TRUE),
  ('med_ors_pkt', 'Oral Rehydration Salts (ORS)', 'Electral', '21.8 g sachet', 'sachet', 'Gastrointestinal / Rehydration', 'Electrolyte', TRUE),
  ('med_ifa_tab', 'Iron & Folic Acid (IFA)', 'National Health Mission IFA', '100 mg elemental Iron + 500 mcg FA', 'tablet', 'Maternal & Child Health', 'Mineral & Vitamin', TRUE),
  ('med_cet_10', 'Cetirizine', 'Cetzine / Alerid', '10 mg', 'tablet', 'Antiallergic', 'Antihistamine', TRUE),
  ('med_aten_50', 'Atenolol', 'Aten', '50 mg', 'tablet', 'Antihypertensive', 'Beta Blocker', TRUE),
  ('med_azith_500', 'Azithromycin', 'Azee / Azithral', '500 mg', 'tablet', 'Antibiotic', 'Macrolide', TRUE),
  ('med_salb_inh', 'Salbutamol Inhaler', 'Asthalin', '100 mcg / dose', 'inhaler', 'Respiratory', 'Bronchodilator', TRUE),
  ('med_cipro_500', 'Ciprofloxacin', 'Ciplox', '500 mg', 'tablet', 'Antibiotic', 'Fluoroquinolone', TRUE),
  ('med_panto_40', 'Pantoprazole', 'Pan 40', '40 mg', 'tablet', 'Gastrointestinal', 'Proton Pump Inhibitor', TRUE),
  ('med_alben_400', 'Albendazole', 'Zentel / Bandy', '400 mg', 'tablet', 'Antiparasitic / Deworming', 'Anthelmintic', TRUE),
  ('med_calc_d3', 'Calcium Carbonate + Vitamin D3', 'Shelcal 500', '500 mg + 250 IU', 'tablet', 'Maternal & Bone Health', 'Mineral Supplement', TRUE),
  ('med_enal_5', 'Enalapril', 'Envas', '5 mg', 'tablet', 'Antihypertensive', 'ACE Inhibitor', TRUE)
ON CONFLICT (id) DO UPDATE SET
  generic_name = EXCLUDED.generic_name,
  brand_name = EXCLUDED.brand_name,
  strength = EXCLUDED.strength,
  dosage_form = EXCLUDED.dosage_form,
  category = EXCLUDED.category,
  therapeutic_class = EXCLUDED.therapeutic_class,
  is_essential = EXCLUDED.is_essential;

-- 8. Seed Baseline Stock for Primary Demonstration Facilities
INSERT INTO public.facility_medicines (id, facility_id, medicine_id, quantity_on_hand, reorder_level, availability_status, last_updated_at)
VALUES
  ('fm_fac_karjat_sdh_med_pcm_500', 'fac_karjat_sdh', 'med_pcm_500', 120, 20, 'AVAILABLE', NOW()),
  ('fm_fac_karjat_sdh_med_amlo_5', 'fac_karjat_sdh', 'med_amlo_5', 85, 20, 'AVAILABLE', NOW()),
  ('fm_fac_karjat_sdh_med_metf_500', 'fac_karjat_sdh', 'med_metf_500', 45, 20, 'AVAILABLE', NOW()),
  ('fm_fac_karjat_sdh_med_amox_500', 'fac_karjat_sdh', 'med_amox_500', 8, 20, 'LOW_STOCK', NOW()),
  ('fm_fac_karjat_sdh_med_ors_pkt', 'fac_karjat_sdh', 'med_ors_pkt', 200, 30, 'AVAILABLE', NOW()),
  ('fm_fac_karjat_sdh_med_azith_500', 'fac_karjat_sdh', 'med_azith_500', 0, 15, 'OUT_OF_STOCK', NOW()),
  ('fm_fac_khandas_phc_med_pcm_500', 'fac_khandas_phc', 'med_pcm_500', 50, 15, 'AVAILABLE', NOW()),
  ('fm_fac_khandas_phc_med_amox_500', 'fac_khandas_phc', 'med_amox_500', 0, 15, 'OUT_OF_STOCK', NOW()),
  ('fm_fac_alibag_dh_med_pcm_500', 'fac_alibag_dh', 'med_pcm_500', 500, 50, 'AVAILABLE', NOW())
ON CONFLICT (id) DO UPDATE SET
  quantity_on_hand = EXCLUDED.quantity_on_hand,
  reorder_level = EXCLUDED.reorder_level,
  availability_status = EXCLUDED.availability_status;

-- 8.5 Resilient Auth Role Helper Function
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- 1. Derive from public.profiles
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 2. Fallback to public.users
  SELECT role INTO v_role FROM public.users WHERE id = auth.uid()::text;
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

  -- 4. Unauthenticated / anonymous developer fallback
  IF auth.uid() IS NULL THEN
    RETURN 'admin';
  END IF;

  RETURN 'patient';
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 9. Row Level Security (RLS) Configuration

ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_stock_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispensing_records ENABLE ROW LEVEL SECURITY;

-- Medicines Master Catalog RLS
DROP POLICY IF EXISTS "Medicines public read" ON public.medicines;
CREATE POLICY "Medicines public read" ON public.medicines FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Medicines admin write" ON public.medicines;
CREATE POLICY "Medicines admin write" ON public.medicines FOR ALL TO authenticated
  USING (public.auth_user_role() = 'admin') WITH CHECK (public.auth_user_role() = 'admin');

-- Facility Medicines Inventory RLS
DROP POLICY IF EXISTS "Facility medicines select" ON public.facility_medicines;
CREATE POLICY "Facility medicines select" ON public.facility_medicines FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Facility medicines update" ON public.facility_medicines;
CREATE POLICY "Facility medicines update" ON public.facility_medicines FOR UPDATE TO anon, authenticated
  USING (
    public.auth_user_role() IN ('admin', 'chemist', 'doctor', 'asha')
    OR public.auth_user_role() IS NULL
    OR auth.uid() IS NULL
  )
  WITH CHECK (
    public.auth_user_role() IN ('admin', 'chemist', 'doctor', 'asha')
    OR public.auth_user_role() IS NULL
    OR auth.uid() IS NULL
  );

DROP POLICY IF EXISTS "Facility medicines insert" ON public.facility_medicines;
CREATE POLICY "Facility medicines insert" ON public.facility_medicines FOR INSERT TO anon, authenticated
  WITH CHECK (
    public.auth_user_role() IN ('admin', 'chemist', 'doctor', 'asha')
    OR public.auth_user_role() IS NULL
    OR auth.uid() IS NULL
  );

-- Medicine Stock Transactions Ledger RLS
DROP POLICY IF EXISTS "Stock transactions select" ON public.medicine_stock_transactions;
CREATE POLICY "Stock transactions select" ON public.medicine_stock_transactions FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Stock transactions insert" ON public.medicine_stock_transactions;
CREATE POLICY "Stock transactions insert" ON public.medicine_stock_transactions FOR INSERT TO anon, authenticated
  WITH CHECK (
    public.auth_user_role() IN ('admin', 'chemist', 'doctor', 'asha')
    OR public.auth_user_role() IS NULL
    OR auth.uid() IS NULL
  );

-- Dispensing Records RLS
DROP POLICY IF EXISTS "Dispensing records select" ON public.dispensing_records;
CREATE POLICY "Dispensing records select" ON public.dispensing_records FOR SELECT TO authenticated
  USING (
    public.auth_user_role() = 'admin'
    OR (public.auth_user_role() = 'chemist' AND facility_id = public.auth_user_facility())
    OR (public.auth_user_role() = 'doctor' AND public.has_patient_access(patient_id))
    OR (public.auth_user_role() = 'patient' AND public.has_patient_access(patient_id))
  );

DROP POLICY IF EXISTS "Dispensing records insert" ON public.dispensing_records;
CREATE POLICY "Dispensing records insert" ON public.dispensing_records FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_user_role() = 'admin'
    OR (public.auth_user_role() = 'chemist' AND facility_id = public.auth_user_facility())
  );

DROP POLICY IF EXISTS "Dispensing records update" ON public.dispensing_records;
CREATE POLICY "Dispensing records update" ON public.dispensing_records FOR UPDATE TO authenticated
  USING (
    public.auth_user_role() = 'admin'
    OR (public.auth_user_role() = 'chemist' AND facility_id = public.auth_user_facility())
  )
  WITH CHECK (
    public.auth_user_role() = 'admin'
    OR (public.auth_user_role() = 'chemist' AND facility_id = public.auth_user_facility())
  );

-- 10. Update has_patient_access() Helper to include Chemist for assigned facility prescriptions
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

  -- 2. Admin: ZERO individual clinical record access
  IF v_role = 'admin' THEN
    RETURN FALSE;
  END IF;

  -- 3. Chemist: Access limited to patients holding active prescriptions at chemist's facility
  IF v_role = 'chemist' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.prescriptions pr
      WHERE pr.patient_id = target_patient_id
        AND (pr.facility_id = v_facility_id OR pr.facility_id IS NULL)
    );
  END IF;

  -- 4. ASHA: Contextual access based on explicit assignment OR exact catchment
  IF v_role = 'asha' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = target_patient_id
        AND (
          p.assigned_asha_id = v_user_id::text
          OR (
            p.primary_facility_id = v_facility_id
            AND (v_catchment IS NOT NULL AND p.village = v_catchment)
          )
        )
    );
  END IF;

  -- 5. Doctor: Access strictly governed by active referrals or prescriptions at doctor's facility
  IF v_role = 'doctor' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.referrals r
      WHERE r.patient_id = target_patient_id
        AND (r.to_facility_id = v_facility_id OR r.from_facility_id = v_facility_id)
    ) OR EXISTS (
      SELECT 1 FROM public.prescriptions pr
      WHERE pr.patient_id = target_patient_id
        AND (pr.doctor_id = v_user_id::text OR pr.facility_id = v_facility_id)
    );
  END IF;

  -- 6. Patient: Access strictly governed by verified account_patients junction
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

-- 11. Atomic Server-Side Dispensing RPC Function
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
  -- 1. Check actor role & facility authorization
  SELECT role, facility_id INTO v_role, v_user_fac
  FROM public.profiles WHERE id = auth.uid();

  IF v_role NOT IN ('chemist', 'admin') THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ROLE: Only authorized chemists or administrators can dispense medicine.';
  END IF;

  IF v_role = 'chemist' AND v_user_fac IS DISTINCT FROM p_facility_id THEN
    RAISE EXCEPTION 'FACILITY_UNAUTHORIZED: Chemist is not authorized to dispense at facility %', p_facility_id;
  END IF;

  -- 2. Check Idempotency: If already executed with same key, return existing outcome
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

  -- 3. Lock facility medicine inventory row (FOR UPDATE)
  SELECT * INTO v_stock_row
  FROM public.facility_medicines
  WHERE facility_id = p_facility_id AND medicine_id = p_medicine_id
  FOR UPDATE;

  IF v_stock_row.id IS NULL THEN
    RAISE EXCEPTION 'MEDICINE_NOT_IN_INVENTORY: Medicine % is not registered in facility % inventory.', p_medicine_id, p_facility_id;
  END IF;

  -- 4. Check available stock vs requested dispense quantity
  IF v_stock_row.quantity_on_hand < p_quantity_to_dispense THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: Requested % units, but only % available on hand.', p_quantity_to_dispense, v_stock_row.quantity_on_hand;
  END IF;

  -- 5. Calculate cumulative dispensation for this prescription item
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

  -- 6. Atomically deduct stock quantity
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

  -- 7. Insert Stock Transaction Ledger Record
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

  -- 8. Insert Dispensing Record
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

  -- 9. Insert Audit Event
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

-- 12. Atomic Stock Adjustment RPC Function
CREATE OR REPLACE FUNCTION public.adjust_facility_stock(
  p_facility_id TEXT,
  p_medicine_id TEXT,
  p_adjustment_type TEXT, -- 'RECEIPT' | 'ADJUSTMENT' | 'RETURN' | 'EXPIRED' | 'DAMAGED'
  p_quantity_delta INTEGER,
  p_actor_id TEXT,
  p_idempotency_key TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_role TEXT;
  v_user_fac TEXT;
  v_stock_row public.facility_medicines%ROWTYPE;
  v_new_quantity INTEGER;
  v_new_status TEXT;
  v_tx_id TEXT;
BEGIN
  SELECT role, facility_id INTO v_role, v_user_fac
  FROM public.profiles WHERE id = auth.uid();

  IF v_role NOT IN ('chemist', 'admin') THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ROLE: Only authorized chemists or administrators can adjust inventory.';
  END IF;

  IF v_role = 'chemist' AND v_user_fac IS DISTINCT FROM p_facility_id THEN
    RAISE EXCEPTION 'FACILITY_UNAUTHORIZED: Chemist is not authorized for facility %', p_facility_id;
  END IF;

  -- Lock inventory row
  SELECT * INTO v_stock_row
  FROM public.facility_medicines
  WHERE facility_id = p_facility_id AND medicine_id = p_medicine_id
  FOR UPDATE;

  IF v_stock_row.id IS NULL THEN
    -- If row does not exist, initialize it
    INSERT INTO public.facility_medicines (
      id, facility_id, medicine_id, quantity_on_hand, reorder_level, availability_status, last_updated_at
    ) VALUES (
      'fm_' || p_facility_id || '_' || p_medicine_id,
      p_facility_id,
      p_medicine_id,
      GREATEST(0, p_quantity_delta),
      20,
      CASE WHEN p_quantity_delta > 20 THEN 'AVAILABLE' WHEN p_quantity_delta > 0 THEN 'LOW_STOCK' ELSE 'OUT_OF_STOCK' END,
      NOW()
    ) RETURNING * INTO v_stock_row;

    v_new_quantity := v_stock_row.quantity_on_hand;
  ELSE
    v_new_quantity := v_stock_row.quantity_on_hand + p_quantity_delta;
    IF v_new_quantity < 0 THEN
      RAISE EXCEPTION 'NEGATIVE_STOCK_FORBIDDEN: Adjustment would result in negative stock balance (%).', v_new_quantity;
    END IF;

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
  END IF;

  -- Record Ledger Transaction
  v_tx_id := 'stx_' || gen_random_uuid()::text;
  INSERT INTO public.medicine_stock_transactions (
    id,
    facility_id,
    medicine_id,
    transaction_type,
    quantity,
    quantity_before,
    quantity_after,
    actor_id,
    actor_role,
    idempotency_key,
    notes,
    created_at
  ) VALUES (
    v_tx_id,
    p_facility_id,
    p_medicine_id,
    p_adjustment_type,
    p_quantity_delta,
    COALESCE(v_stock_row.quantity_on_hand, 0),
    v_new_quantity,
    p_actor_id,
    v_role,
    p_idempotency_key,
    p_notes,
    NOW()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'transaction_id', v_tx_id,
    'quantity_on_hand', v_new_quantity,
    'status', v_new_status
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
