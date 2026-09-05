# Jan-Aarogya — ASHA Assessment & Closed-Loop Care Gap Analysis

**Document Version:** 1.0  
**Audit Date:** 2026-09-05  
**Context:** SIH Problem Statement 26133 — Closed-Loop Care Coordination Refinement  
**Auditor:** Antigravity Forensic Engineering  

---

## 1. Executive Summary

This forensic gap analysis systematically compares Jan-Aarogya's current codebase against the 16 core requirements of the ASHA Community Health Assessment and Closed-Loop Care Workflow. Each requirement is analyzed for current implementation status, identified architectural or operational gaps, and precise mitigation actions.

---

## 2. Requirement-by-Requirement Gap Matrix

| # | Requirement | Current Codebase State | Identified Gap | Required Mitigation / Target Implementation |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Visit Focus controls the assessment** | `CHECKING_REASONS` selector in `RecordVitalsScreen.tsx` sets `checkingReason` in local state. | Selecting a focus does not adapt or filter the form; all sections (BP, Repeat BP, Pulse, SpO2, Temp, Glucose, all symptoms) render uniformly. | Implement `visitFocusConfig.ts`. Map focus to primary vitals, secondary expandable vitals, priority symptoms, and warning signs. Render form adaptively. |
| **2** | **Focus-appropriate questions** | All 9 focuses share the identical input schema and layout. | Adult BP and reference hints display even when Child Health is selected; RBS is not prioritized in Blood Sugar focus; Post Follow-up shows a blank visit form instead of open tasks. | Create dynamic focus-specific field configurations. In `CHILD` mode, de-emphasize BP and highlight feeding/temp/age. In `POST_FOLLOWUP` mode, display open care obligations first. |
| **3** | **Canonical normalized clinical data** | Vitals stored in `vitals`, symptoms in `symptoms`, assessments in `risk_assessments`, episodes in `care_episodes`. | None. Normalized relational model is solid and authoritative. | Preserve existing table structures and repositories (`encounterRepository`, `careEpisodeRepository`). Do not create parallel disease-specific tables. |
| **4** | **Advisory decision support (no ASHA diagnosis)** | `src/features/triage/riskEngine.ts` calculates rule triggers, score, tier, and advisory recommended action. | None. Pure rule engine already outputs non-diagnostic recommendations. | Retain `riskEngine.ts`. Ensure UI labels explicitly declare "PROTOCOL GUIDANCE (ADVISORY)" and never issue diagnostic text like "Hypertension confirmed". |
| **5** | **Structured access barriers** | `ACCESS_BARRIERS_OPTIONS` defined in `RecordVitalsScreen.tsx`; stored as JSON array on `care_episodes.access_barriers`. | Access barriers were not displayed in the Doctor Referral Detail screen or linked to doctor clinical notes. | Expose structured barriers in `DoctorReferralDetailScreen` handoff card and ensure `evaluateCareBlocker` takes them into account. |
| **6** | **Next Action dynamically derived** | Card shows "Save Visit Record" or "Route Referral" based on triage tier. | Next action lacked rich semantic state derivation across all 8 universal types (`COMMUNITY_MONITORING`, `FOLLOW_UP`, `DOCTOR_REVIEW`, `FACILITY_REFERRAL`, `EMERGENCY_ESCALATION`, etc.). | Implement dynamic Next Action derivation based on clinical tier, access barriers, and visit focus context. |
| **7** | **Meaningful ASHA doctor handoff** | `DoctorReferralDetailScreen` displays `currentReferral.reason` and latest patient vitals from any encounter. | Lacks structured ASHA handoff card (Visit Focus, full vitals with repeat BP, structured symptoms with severity/duration, access barriers, ASHA notes, baseline). | Build authoritative `AshaClinicalHandoffCard` in `DoctorReferralDetailScreen` populated from the referral's source encounter. |
| **8** | **Doctor direct intake** | `referralRepository.intakeReferral` and `referralStateMachine` allow transitioning `Created` / `Routed` -> `Patient Reached`. | Verified by test `test_doctor_direct_intake_e2e.mjs`. | Ensure `DoctorReferralDetailScreen` and queue filters keep intaken referrals visible under `in_progress` / `all`. |
| **9** | **Doctor sends tasks back to ASHA** | `DoctorConsultationWorkspaceScreen` includes `COMMON_ASHA_TASKS` and saves to `asha_tasks` table. | Delegation works, but ASHA daily worklist navigation didn't pass task ID to pre-load follow-up visit. | Update `AshaDailyWorklistScreen` to pass `initialFocus: 'FOLLOWUP'` and `targetTaskId` when navigating to `RecordVitalsScreen`. |
| **10** | **ASHA completes/updates specific task** | Lines 814–836 of `RecordVitalsScreen.tsx` blindly marked ALL pending tasks for the patient as `COMPLETED` on any save. | Critical architectural flaw: auto-completed unrelated tasks without ASHA confirmation. | **Fix immediately:** Only complete the specific task selected by the ASHA in `FOLLOWUP` focus. Pass `sourceEncounterId` and recorded observations. |
| **11** | **Care loop returns to doctor when needed** | Follow-up encounter can trigger a new referral or update episode severity. | Loop re-evaluation was sometimes missed if care episode blocker was not re-computed. | Enforce `careEpisodeRepository.evaluateCareBlocker(careEpisodeId)` on every visit save, updating episode status truthfully. |
| **12** | **Role-appropriate projections of same care state** | Patient sees simplified instructions; ASHA sees field worklist; Doctor sees clinical workspace. | Maintained across `PatientHealthHomeScreen`, `AshaDailyWorklistScreen`, `DoctorReferralQueueScreen`. | Verify no internal database UUIDs, WAL details, or technical sync fields leak into patient or ASHA screens. |
| **13** | **Offline-first behavior intact** | SQLite WAL + `sync_queue` outbox handles local transactions and background sync. | Verified: 21/21 sync scenarios pass in `run_tests.mjs`. | Preserve transactional writes and avoid any online-dependent blocking calls in field forms. |
| **14** | **Existing sync/auth/RLS/referral logic unbroken** | Explicit remote allowlist in `syncEngine.ts` prevents schema cache errors. | Must ensure referral schema contract (13 columns) is strictly maintained. | Run full regression suite after all edits to verify 0 regressions. |
| **15** | **No fake clinical or operational data** | Verified: 42 verified facilities in Maharashtra master network; truthful bed and medicine models. | Unrecorded vitals occasionally displayed empty dashes without explaining they were unmeasured. | Always display `"Not recorded"` or `"Not available"` when data is absent. |
| **16** | **Existing tested infrastructure reused** | Authoritative repositories exist for all domains. | No parallel repositories or subsystems required. | Extend existing repositories and services rather than creating duplicates. |

---

## 3. Implementation Resolution & Verification Status

All 16 identified architectural gaps have been resolved:

1. **Visit Focus Engine:** Implemented in `src/features/patient/config/visitFocusConfig.ts`. Automated test verified (`Item A`, `Item B`).
2. **Focus-Appropriate Questions:** Implemented in `RecordVitalsScreen.tsx`. Fields organized into primary and secondary ("Additional Measurements"). Automated test verified (`Item B`).
3. **Canonical Normalized Clinical Data:** Preserved across `vitals`, `symptoms`, `encounters`, `care_episodes`. No parallel tables created. Automated test verified (`Item L`, `Item M`).
4. **Advisory Decision Support:** `triageEngine` remains the single clinical decision authority. Zero UI thresholds in config or screen. Automated test verified (`Item E`, `Item F`, `§38`).
5. **Structured Access Barriers:** Persisted as canonical JSON array; rendered in Doctor Handoff. Automated test verified (`Item Q`).
6. **Next Action Derivation:** Implemented in `src/features/triage/nextActionResolver.ts`. Pure domain resolver. Automated test verified (`Item G`).
7. **ASHA Doctor Handoff:** Structured handoff with explicit provenance, "Not recorded" for unmeasured vitals, and access considerations implemented in `DoctorReferralDetailScreen.tsx`. Automated test verified (`Item Q`).
8. **Doctor Direct Intake:** Created/Routed ➔ Patient Reached ➔ In Consultation preserved and tested. Automated test verified (`Item R`).
9. **Doctor Task Delegation:** Consultation links task to patient and care episode. Automated test verified (`Item S`).
10. **Elimination of Blind Auto-Completion:** Unsafe auto-completion removed from `RecordVitalsScreen.tsx`. Generic visits complete 0 tasks; targeted visits complete only the chosen task. Automated test verified (`Item H`, `Item I`, `Item J`, `Item K`, `§37`).
11. **Care Loop Reevaluation:** Care Episode recomputes `current_blocker` dynamically based on relational obligations. Automated test verified (`Item V`, `test_care_blocker_adversarial_e2e.mjs`).
12. **Role-Appropriate Projections:** No technical database IDs, UUIDs, or internal sync details leaked to user. Automated test verified (`Item Q`).
13. **Offline-First Persistence:** SQLite transactions and local WAL staging preserved. Automated test verified (`test_master_sih_cross_role_loop_e2e.mjs`).
14. **Sync & Referral Schema Contract:** 13-column remote schema contract preserved; source encounter carried in `status_history[0].metadata`. Automated test verified (`Item N`, `§35`, `§39`).
15. **Truthful Unmeasured States:** Unmeasured vitals display `"Not recorded"`. Automated test verified (`Item Q`).
16. **Existing Tested Infrastructure Reused:** Zero duplicate triage engines, repositories, or sync mechanisms created. Automated test verified.

**Verdict:** All 16 architectural gaps resolved. Automated test verified. Physical Android verification pending.
