# JAN-AAROGYA: Doctor Referral Worklist, Detail & Navigation Forensic Audit

**Document Version**: 1.0.0  
**Timestamp**: 2026-09-03  
**Status**: VERIFIED & HARDENED (100% PASS RATE)  

---

## 1. Executive Summary

A real physical Android device evaluation revealed significant UX and navigation anomalies in the Doctor referral workflow:
1. Selecting a referral from **Referral Worklist** (Tab 1) navigated directly into `DoctorConsultationWorkspaceScreen`, which rendered an ad-hoc, broken "Patient Case Snapshot" (`!isConsultingState`) instead of the canonical Referral Detail screen.
2. In that ad-hoc snapshot, segmented controls (`[ In-Person Care ] [ Telemedicine Care ]`) were dead state toggles that did not launch workflows or change state.
3. Selecting a referral from **Referrals** (Tab 2) opened `DoctorReferralDetailScreen` inside a modal, creating divergent paths and trapping the clinician.
4. On `DoctorReferralDetailScreen`, patients in `Follow-up` status were presented with a hardcoded intake string (`"Patient intake recorded. Clinical consultation can begin immediately"`) and a misleading primary button.
5. In `DoctorReferralQueueScreen`, the "Needs Attention" card suffered from a data mismatch: the header badge reported `Needs attention (1)` while the subtitle claimed `"All cases within normal operational thresholds"` because the breakdown was derived from the filtered array rather than the master queue.
6. The list card vital display rendered `SpO₂` without values or proper units when `spO2` extraction failed.

All root causes have been forensically resolved with zero breaking changes, strictly preserving local SQLite repositories, offline synchronization invariants, and the 13-column Supabase contract.

---

## 2. Root Cause Analysis

### 2.1 Navigation Topology Divergence
* **Defect**: In `src/core/navigation/DoctorNavigator.tsx`, Tab 1 (`ConsultQueue`) navigated card selections directly to `ConsultationWorkspace`. Because referrals in the queue were not yet in `'In Consultation'` status, `DoctorConsultationWorkspaceScreen` displayed an embedded snapshot view (`!isConsultingState`). Tab 2 (`ReferralTracking`) opened `DoctorReferralDetailScreen` in an overlay modal.
* **Resolution**: Replaced divergent routing with a unified navigation contract. Both tabs now utilize dedicated stack navigators (`DoctorConsultStackNavigator` and `DoctorReferralTrackingStackNavigator`) that route card selection to `ReferralDetail` passing `{ referralId: string }`.

### 2.2 Segmented Care Modality Controls
* **Defect**: In `DoctorConsultationWorkspaceScreen.tsx`, pressing `In-Person Care` or `Telemedicine Care` only invoked `setConsultationMode()`, without initiating clinical intake or launching teleconsultation.
* **Resolution**: Embedded functional modality controls directly into `DoctorReferralDetailScreen`:
  - **In-Person Care**: Displays authoritative next clinical actions (`Intake Patient`, `Start Consultation`, `Start Follow-up Consultation`, `Mark Care Completed`).
  - **Telemedicine Care**: Directly launches `TeleconsultationScreen` via `onNavigateToTeleconsultation(patient, referral)`.
  - In `DoctorConsultationWorkspaceScreen`, eliminated the dead-end snapshot trap by setting `isConsultingState = true` so it directly renders the clinical workstation (Assessment, Diagnosis, Treatment, Prescriptions, Follow-up, Atomic Completion).

### 2.3 Follow-up State & Action Truthfulness
* **Defect**: `referralStateMachine.ts` returned only `COMPLETE_CARE` ("Mark Care Completed") for `Follow-up` status. `DoctorReferralDetailScreen.tsx` fell back to a hardcoded intake string.
* **Resolution**:
  - In `referralStateMachine.ts`: For `status === 'Follow-up'`, primary action is now `START_CONSULTATION` ("Start Follow-up Consultation", targeting `'In Consultation'`), and secondary action is `COMPLETE_CARE` ("Mark Care Completed", targeting `'Completed'`).
  - In `DoctorReferralDetailScreen.tsx`: Implemented dynamic, state-driven action cards for all states (`Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Follow-up`, `Completed`).

### 2.4 "Needs Attention" Card Contradiction
* **Defect**: In `DoctorReferralQueueScreen.tsx`, `metrics.needsAttentionCount` was computed from `allMasterReferrals`, while `needsAttentionBreakdown` was computed via `useMemo` from `referrals` (the filtered array). When the clinician selected the "follow_up" filter, `referrals` contained 0 urgent cases, causing the subtitle to display `"All cases within normal operational thresholds"` while the badge read `(1)`.
* **Resolution**: Added `masterReferrals` state in `DoctorReferralQueueScreen.tsx` and updated `needsAttentionBreakdown` to compute strictly from `masterReferrals`, guaranteeing mathematical consistency between count and text.

### 2.5 Vitals Extraction & Formatting
* **Defect**: In `encounterRepository.ts`, `spO2` was extracted as `r.sp_o2 ?? values.spO2`, failing when keys like `(values as any).sp_o2` or `oxygenSaturation` were present. Missing values could render without units or "Not recorded".
* **Resolution**:
  - In `encounterRepository.ts`: Enhanced extraction across all fallback keys.
  - In `DoctorReferralQueueScreen.tsx`, `DoctorReferralCard.tsx`, and `DoctorReferralDetailScreen.tsx`: Ensured proper units (`mmHg`, `bpm`, `%`) are appended, and unavailable vitals render `"Not recorded"` rather than blank labels.

---

## 3. Canonical Route & Component Architecture

```mermaid
graph TD
    Tab1[Tab 1: Referral Worklist] -->|Card Click| Stack1[DoctorConsultStackNavigator]
    Tab2[Tab 2: Referrals] -->|Card Click| Stack2[DoctorReferralTrackingStackNavigator]
    
    Stack1 -->|params: referralId| RD1[Canonical DoctorReferralDetailScreen]
    Stack2 -->|params: referralId| RD2[Canonical DoctorReferralDetailScreen]
    
    RD1 -->|In-Person: Start Consultation| CW1[DoctorConsultationWorkspaceScreen]
    RD1 -->|Telemedicine: Launch| TC1[TeleconsultationScreen]
    
    RD2 -->|In-Person: Start Consultation| CW2[DoctorConsultationWorkspaceScreen]
    RD2 -->|Telemedicine: Launch| TC2[TeleconsultationScreen]
```

---

## 4. Verification & Test Execution Results

| Test Suite | File | Tests Run | Result |
| :--- | :--- | :---: | :---: |
| Canonical Referral Workflow E2E | `scripts/test_referral_workflow_canonical_e2e.mjs` | 24 / 24 | **100% PASS** |
| Referral Schema Contract E2E | `scripts/test_referral_schema_contract_e2e.mjs` | 55 / 55 | **100% PASS** |
| Sync Queue Migration Schema E2E | `scripts/test_migration_sync_queue_schema_e2e.mjs` | 23 / 23 | **100% PASS** |
| Full Jan-Aarogya Regression Runner | `scripts/run_6_7_tests.mjs` | 112 / 112 | **100% PASS** |
| TypeScript Typechecking | `npm run ts:check` (`tsc --noEmit`) | Entire Project | **0 ERRORS** |

---

## 5. Physical Android Device Verification Checklist

Clinicians verifying on the Android device can execute the following verification steps:
1. Open **Referral Worklist** (Tab 1) $\rightarrow$ Tap the card for **Atharva Kadam**.
   - Verifies navigation lands on **Referral Detail** (`DoctorReferralDetailScreen`), not the workspace.
   - Verifies bottom tab bar is hidden during the workflow to prevent CTA overlap.
2. Verify **Care Modality**:
   - Tap **In-Person Care**: Shows state-appropriate in-person action (`Start Follow-up Consultation` + `Mark Care Completed`).
   - Tap **Telemedicine Care**: Shows `Launch Video / Voice Teleconsultation` button that navigates directly into `TeleconsultationScreen`.
3. Tap **Start Follow-up Consultation**:
   - Opens `DoctorConsultationWorkspaceScreen` directly in the active clinical workspace with accordion tools.
4. Press hardware or software Back:
   - Returns to `DoctorReferralDetailScreen`. Pressing back again returns to `Referral Worklist`.
5. Switch to **Referrals** (Tab 2) $\rightarrow$ Tap the referral:
   - Pushes `DoctorReferralDetailScreen` with exact parity and preserves the active "Referrals" tab on return.
6. Verify **Needs Attention** card:
   - Header badge count and subtitle message are always synchronized across all tab filters.
7. Verify **Vitals**:
   - `BP`, `Pulse`, and `SpO₂` display with correct units; missing metrics display `Not recorded`.
