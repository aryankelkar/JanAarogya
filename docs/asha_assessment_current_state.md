# Jan-Aarogya — ASHA Community Health Assessment: Current State Audit

**Audit Date:** 2026-09-05  
**Context:** SIH Problem Statement 26133 — Closed-Loop Care Coordination  
**Auditor:** Antigravity Forensic Engineering  

---

## 1. Executive Summary & Forensic Scope

This document provides a forensic code-level audit of the current ASHA assessment and visit recording architecture in Jan-Aarogya. It locates all relevant source files, analyzes data flow from UI input through SQLite repositories and sync serialization to Supabase/PostgreSQL, and evaluates how clinical decision support, access barriers, and task completions are handled.

---

## 2. Component & File Inventory

| Component Responsibility | Exact File Location | Key Functions / Entities |
| :--- | :--- | :--- |
| **Visit Recording Screen** | [`src/features/patient/screens/RecordVitalsScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/patient/screens/RecordVitalsScreen.tsx) | `RecordVitalsScreen`, `CHECKING_REASONS`, `handleSave` |
| **ASHA Daily Worklist** | [`src/features/asha/screens/AshaDailyWorklistScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/asha/screens/AshaDailyWorklistScreen.tsx) | `AshaDailyWorklistScreen`, `loadWorklist` |
| **ASHA Navigation Stack** | [`src/core/navigation/AshaNavigator.tsx`](file:///c:/SIH/JanAarogya/src/core/navigation/AshaNavigator.tsx) | `AshaPatientStackNavigator`, `RecordVitalsDetail` |
| **Patient Care Journey** | [`src/features/patient/screens/CareJourneyScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/patient/screens/CareJourneyScreen.tsx) | `CareJourneyScreen`, `loadTimeline` |
| **Patient Health Home (Patient View)** | [`src/features/patient/screens/PatientHealthHomeScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/patient/screens/PatientHealthHomeScreen.tsx) | `PatientHealthHomeScreen` |
| **Encounter Persistence** | [`src/storage/repositories/encounterRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/encounterRepository.ts) | `createEncounter`, `getById`, `getVitalsByPatient` |
| **Care Episode Persistence** | [`src/storage/repositories/careEpisodeRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/careEpisodeRepository.ts) | `createEpisode`, `evaluateCareBlocker`, `recordAccessBarriers` |
| **ASHA Task Repository** | [`src/storage/repositories/ashaTaskRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/ashaTaskRepository.ts) | `createTask`, `completeTask`, `getTasksForPatient` |
| **Follow-up Repository** | [`src/storage/repositories/followupRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/followupRepository.ts) | `createFollowup`, `completeFollowup`, `getByPatientId` |
| **Referral Repository** | [`src/storage/repositories/referralRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/referralRepository.ts) | `create`, `updateStatus`, `getDoctorQueue` |
| **Doctor Referral Queue** | [`src/features/referral/screens/DoctorReferralQueueScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/referral/screens/DoctorReferralQueueScreen.tsx) | `DoctorReferralQueueScreen`, `loadData` |
| **Doctor Referral Detail / Handoff** | [`src/features/referral/screens/DoctorReferralDetailScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/referral/screens/DoctorReferralDetailScreen.tsx) | `DoctorReferralDetailScreen`, `handleActionPress` |
| **Doctor Consultation Workspace** | [`src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx) | `DoctorConsultationWorkspaceScreen`, `completeConsultation` |
| **Consultation Service** | [`src/services/consultationService.ts`](file:///c:/SIH/JanAarogya/src/services/consultationService.ts) | `completeConsultation`, `DelegatedAshaTaskInput` |
| **Risk / CDSS Engine** | [`src/features/triage/riskEngine.ts`](file:///c:/SIH/JanAarogya/src/features/triage/riskEngine.ts) | `evaluateRisk`, `hasClinicalInputs`, `isAssessmentSufficientForLowRisk` |
| **Voice & Multilingual TTS** | [`src/services/voiceService.ts`](file:///c:/SIH/JanAarogya/src/services/voiceService.ts) | `voiceService`, `speak`, `stop`, `prepareClinicalSpeechText` |
| **Sync Serializers & Outbox** | [`src/features/sync/syncEngine.ts`](file:///c:/SIH/JanAarogya/src/features/sync/syncEngine.ts) | `serializeReferralForSync`, `REMOTE_TABLE_COLUMNS`, `pushQueue` |
| **SQLite Schema & Migrations** | [`src/storage/schema.ts`](file:///c:/SIH/JanAarogya/src/storage/schema.ts), [`src/storage/migrations.ts`](file:///c:/SIH/JanAarogya/src/storage/migrations.ts) | `encounters`, `care_episodes`, `referrals`, `asha_tasks`, `followups` |
| **Supabase Remote Schema** | `supabase/migrations/` | Verified schema tables and RLS policies |

---

## 3. Detailed Data Flow Analysis

### 3.1 Patient Identification & Visit Entry
- The ASHA selects a patient from `PatientListScreen` or `AshaDailyWorklistScreen` and navigates to `RecordVitalsScreen` with `{ patient: Patient }`.
- `RecordVitalsScreen` mounts and displays a patient identity banner showing Name, Age, Gender, Village, and unique `patientIdentifier` (e.g. `JA-PAT-XXXXXX`).
- It loads historical baseline measurements via `encounterRepository.getVitalsByPatient(patient.id)`.

### 3.2 Visit Focus Selector State
- `RecordVitalsScreen` defines 9 focus options in `CHECKING_REASONS`:
  `GENERAL`, `BP_NCD`, `DIABETES`, `FEVER`, `RESPIRATORY`, `MATERNAL`, `CHILD`, `FOLLOWUP`, `OTHER`.
- **Current Observation:** The selector stores `checkingReason` in local React state. When clicked, it updates the visual selected pill and determines the `careProgram` mapped during save, but **it does not dynamically tailor or filter the form sections**. Every focus renders identical fields (Systolic BP, Diastolic BP, Heart Rate, SpO2, Temperature, Blood Glucose, Common Symptoms, Notes, Access Barriers).

### 3.3 Clinical Decision Support (CDSS)
- Evaluated in real-time via `evaluateRisk(triageInput)` from `src/features/triage/riskEngine.ts`.
- Pure deterministic rule engine that takes `{ vitals, symptoms, age }` and returns `{ tier, score, triggeredRules, explanation, recommendedAction }`.
- Risk tiers: `low`, `medium`, `high`, `emergency`.
- Safeguard `hasClinicalInputs` ensures the UI starts in `NOT YET ASSESSED` and never outputs false reassurance before inputs are recorded.
- Advisory framing: Labeled as `CLINICAL DECISION SUPPORT (ADVISORY)` without issuing diagnostic statements.

### 3.4 Access Barriers Persistence
- Supported options in `ACCESS_BARRIERS_OPTIONS`:
  - `TRAVEL_BURDEN` (Distance / Time / Terrain)
  - `TRANSPORT` (No Transport)
  - `COST` (Cost / Wage Loss)
  - `SPECIALIST_UNAVAILABLE` (Specialist Missing)
  - `DIAGNOSTIC_UNAVAILABLE` (Lab Test Missing)
  - `MEDICINE_UNAVAILABLE` (Medicine Stockout)
  - `CONNECTIVITY` (No Phone / Network)
  - `LANGUAGE` (Language / Literacy)
- Stored as structured objects `Array<{ type: AccessBarrierType, reportedAt: string }>` on the `care_episodes.access_barriers` column.
- Evaluated by `careEpisodeRepository.evaluateCareBlocker` (e.g. transport barriers yield `WAITING_FOR_TRANSPORT`).

### 3.5 Encounter & Care Episode Persistence
In `RecordVitalsScreen.tsx` `handleSave`:
1. Validates physiological inputs via `vitalsEntrySchema`.
2. Locates active episode or creates a new one via `careEpisodeRepository.createEpisode`.
3. Creates Encounter atomically via `encounterRepository.createEncounter`, inserting:
   - `encounters` row (linking `care_episode_id`, `patient_id`, `actor_type: 'asha'`)
   - `vitals` row (with typed columns `systolic_bp`, `diastolic_bp`, `heart_rate`, `sp_o2`, `temperature_f`, `blood_glucose_mg_dl` + JSON)
   - `symptoms` rows (with `description`, `severity`, `duration_days`)
   - `risk_assessments` row (with `tier`, `triggered_rules`, `explanation`)
4. Re-evaluates relational care blocker via `careEpisodeRepository.evaluateCareBlocker(careEpisodeId)`.

### 3.6 Flawed Auto-Completion Logic (Identified in Audit)
- Lines 814–836 of `RecordVitalsScreen.tsx` currently query all pending ASHA tasks for the patient and mark them all `COMPLETED` regardless of what visit was performed:
  ```typescript
  const pendingTasks = await ashaTaskRepository.getTasksForPatient(patient.id);
  for (const task of pendingTasks.filter(...)) {
    await ashaTaskRepository.completeTask(task.id, encounter.id);
  }
  const pendingFollowups = await followupRepository.getByPatientId(patient.id);
  const earliestPending = pendingFollowups.find((f) => f.status === 'pending');
  if (earliestPending) {
    await followupRepository.completeFollowup(earliestPending.id);
  }
  ```
- **Finding:** This blindly auto-resolves doctor tasks without user selection or verification, directly violating the closed-loop requirement.

### 3.7 Referral Flow & Doctor Queue
- If `andRouteReferral` is selected, `RecordVitalsScreen` invokes `onNavigateToCreateReferral(patient, createdCareNeedId)`.
- Currently, `encounterId` and `careEpisodeId` are omitted from the navigation callback parameters, causing newly created referrals to lose their link to the specific ASHA assessment encounter unless retroactively queried.
- In `DoctorReferralDetailScreen.tsx`, the screen displays the referral and queries `latestVitals`, but lacks a dedicated, structured "ASHA Clinical Handoff" card showing the Visit Focus, reported symptoms, severity, access barriers, and prior baseline comparison.
- When the doctor conducts a consultation in `DoctorConsultationWorkspaceScreen`, they can delegate home monitoring tasks to the ASHA (`COMMON_ASHA_TASKS`). These tasks are saved to `asha_tasks` and sync via `syncEngine.ts`.
- In `AshaDailyWorklistScreen`, doctor tasks are listed under the "Doctor Tasks" tab, but clicking "+ Record Visit" did not pass the target task ID or pre-select the `FOLLOWUP` focus.

---

## 4. Current State Invariants & Health Check

1. **SQLite Database & WAL Integrity:** Clean, verified, running migrations up to v21.
2. **Deterministic Risk Engine:** Pure function with 0 I/O dependencies; fully covered by tests.
3. **Sync Engine:** Topological ordering intact (`care_episodes` -> `encounters` -> `referrals` -> `asha_tasks`).
4. **Offline Capability:** Writes persist to local SQLite and stage in `sync_queue` outbox before cloud push.
5. **No Parallel Clinical Databases:** A single authoritative `encounterRepository`, `careEpisodeRepository`, and `referralRepository` are in place.
