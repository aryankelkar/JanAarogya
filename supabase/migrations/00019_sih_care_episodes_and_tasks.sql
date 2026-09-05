-- =============================================================================
-- Migration: 00019_sih_care_episodes_and_tasks.sql
-- SIH 26133: Care Episodes, ASHA Tasks, and Relational Foreign Keys
-- =============================================================================

-- 1. CARE EPISODES (Canonical Longitudinal Care Coordinator)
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

-- 2. ASHA TASKS (Doctor -> ASHA Closed-Loop Care Delegation)
CREATE TABLE IF NOT EXISTS public.asha_tasks (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  care_episode_id TEXT NOT NULL REFERENCES public.care_episodes(id) ON DELETE CASCADE,
  assigned_by TEXT NOT NULL,
  assigned_to TEXT NOT NULL,
  task_type TEXT NOT NULL,
  title TEXT NOT NULL,
  instructions TEXT,
  priority TEXT NOT NULL DEFAULT 'ROUTINE' CHECK (priority IN ('ROUTINE', 'URGENT', 'HIGH')),
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'OVERDUE')),
  completed_at TIMESTAMPTZ,
  source_encounter_id TEXT REFERENCES public.encounters(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_asha_tasks_assigned_to ON public.asha_tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_patient ON public.asha_tasks(patient_id);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_episode ON public.asha_tasks(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_status ON public.asha_tasks(status);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_due ON public.asha_tasks(due_at);

ALTER TABLE public.asha_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "asha_tasks_read" ON public.asha_tasks;
DROP POLICY IF EXISTS "asha_tasks_write" ON public.asha_tasks;
CREATE POLICY "asha_tasks_read" ON public.asha_tasks FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "asha_tasks_write" ON public.asha_tasks FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_asha_tasks_updated_at ON public.asha_tasks;
CREATE TRIGGER trg_asha_tasks_updated_at BEFORE UPDATE ON public.asha_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. RELATIONAL FOREIGN KEYS ON EXISTING CLINICAL ENTITIES
ALTER TABLE public.encounters ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;
ALTER TABLE public.prescriptions ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;
ALTER TABLE public.followups ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;
ALTER TABLE public.diagnostic_orders ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;
ALTER TABLE public.diagnostic_orders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS care_episode_id TEXT REFERENCES public.care_episodes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_encounters_care_episode ON public.encounters(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_care_episode ON public.prescriptions(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_referrals_care_episode ON public.referrals(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_care_episode ON public.diagnostic_orders(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_appointments_care_episode ON public.appointments(care_episode_id);
