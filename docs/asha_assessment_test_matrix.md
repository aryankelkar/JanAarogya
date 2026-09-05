# ASHA Assessment Test Matrix & Verification Coverage

**Status:** Implemented. Automated test verified.  
**Physical Verification:** Physical Android verification pending. Acoustic Hindi/Marathi TTS verification pending.  
**Last Updated:** 2026-09-05  

---

## 1. Master E2E Closed-Loop Test Matrix (`test_asha_visit_focus_closed_loop_e2e.mjs`)

| Item | Requirement / Scenario | Test Method | Result | Evidence |
|---|---|---|---|---|
| **A** | All 9 Visit Focus configurations exist | Static analysis & canonical list verification | PASS | All 9 canonical keys present (`GENERAL`, `BP_NCD`, `DIABETES`, `FEVER`, `RESPIRATORY`, `MATERNAL`, `CHILD`, `FOLLOWUP`, `OTHER`) |
| **B** | Focus-specific field layout & behavior | Field inspection in config & screen | PASS | Primary/secondary vitals mapped, pediatric & maternal contexts enabled, FOLLOWUP coordination focus verified |
| **C** | Focus switching preserves entered measurements | State machine transition simulation | PASS | Vitals entered under `BP_NCD` remain in state after switching to `FEVER` |
| **D** | Data preservation across form state | State inspection after multi-switch | PASS | Systolic/diastolic values preserved, temperature added, unmeasured vitals remain undefined |
| **E** | Zero threshold logic inside UI config or Screen | Source code static audit | PASS | No hardcoded clinical cutoff values in `visitFocusConfig.ts` or `RecordVitalsScreen.tsx`; delegates to `evaluateRisk` |
| **F** | `triageEngine` is single clinical authority | CDSS rule evaluation execution | PASS | Normal=low, BP 165/102=high, SpO2 88=emergency evaluated correctly |
| **G** | `nextActionResolver` derives Next Action | Resolver invocation with risk results | PASS | Risk results mapped to `EMERGENCY_ESCALATION`, `DOCTOR_REVIEW`, `FACILITY_REFERRAL`, `FOLLOW_UP`, `COMMUNITY_MONITORING` |
| **H** | Generic visit does not complete tasks | Database simulator execution | PASS | Tasks A and B remain pending after generic visit submission |
| **I** | Generic visit does not complete follow-ups | Database simulator execution | PASS | Follow-up C remains scheduled after generic visit submission |
| **J** | Targeted Task T1 completes only T1 | Targeted submission simulation | PASS | Task A transitioned to completed; Task B and Follow-up C remain untouched |
| **K** | Targeted Follow-up F1 completes only F1 | Targeted submission simulation | PASS | Follow-up C transitioned to completed; Task B remains pending |
| **L** | Referral contains exact source encounter | Entity creation & linkage check | PASS | Local referral holds `encounterId: 'enc_asha_20260905_1001'` |
| **M** | Referral contains Care Episode linkage | Entity creation & linkage check | PASS | Local referral holds `careEpisodeId: 'ep_htn_20260905_001'` |
| **N** | Source encounter survives serialization | Serializer execution | PASS | Payload strictly 13 columns; `status_history[0].metadata` contains `sourceEncounterId` |
| **O** | Doctor opens exact source encounter | Detail screen loader simulation | PASS | Exact encounter A (BP 168/104) loaded; newer Encounter B is NOT loaded |
| **P** | Missing source encounter renders unavailable state | Adversarial test with unindexed ID | PASS | Truthful `"ASHA field assessment details unavailable for this referral"` rendered; zero guessing |
| **Q** | Doctor handoff preserves ASHA provenance | UI template string & badge audit | PASS | `"ASHA Observation · Recorded by Frontline ASHA Worker"`, unmeasured as `"Not recorded"`, access considerations rendered |
| **R** | Doctor direct intake works atomically | State machine transition execution | PASS | Created ➔ Patient Reached with doctor and facility attribution recorded |
| **S** | Doctor ➔ ASHA task delegation works | Task creation with episode linkage | PASS | Task linked to patient, care episode, assigned ASHA, and due date |
| **T** | FOLLOWUP opens with targetTaskId | Worklist navigation props audit | PASS | `AshaDailyWorklistScreen` navigates to `RecordVitalsDetail` with `FOLLOWUP` and `task.id` |
| **U** | ASHA completion closes exact task | Worklist task completion simulation | PASS | Target task status set to `completed` with completion vitals |
| **V** | Doctor sees progress; episode reevaluates | Care episode lifecycle audit | PASS | Episode blocker advances from `WAITING_FOR_FOLLOWUP` to `RESOLVED` |

---

## 2. Special Scenarios & Invariant Protections

| Section | Invariant Under Test | Test Scenario | Result |
|---|---|---|---|
| **§34** | Wrong-Encounter Adversarial Protection | Patient has Encounter A (older, linked to referral) and Encounter B (newer). Assert doctor view renders Encounter A. Then remove linkage; assert unavailable message rendered without guessing. | PASS |
| **§35** | Cross-Device Linkage Round-Trip | SQLite referral with `encounter_id` serialized via 13-column schema into `status_history[0].metadata`. Supabase sync simulated; doctor inbound deserializer recreates `ref.encounterId`. Assert exact ID preserved without transformation. | PASS |
| **§36** | Focus Switch Data Preservation & Semantics | Select BP ➔ Enter 160/100 ➔ Switch to Fever ➔ Enter 101.2°F. Assert both values remain; unmeasured vitals are not falsely marked as newly measured. | PASS |
| **§37** | No Blind Auto-Completion | Given Task A, Task B, Follow-up C. Generic visit leaves all 3 untouched. Targeted Task A completes only A. Targeted Follow-up C completes only C. | PASS |
| **§38** | Triage Authority Audit | Static audit of `RecordVitalsScreen.tsx` and `visitFocusConfig.ts` confirms zero clinical threshold numbers (`180`, `120`, `90`). All evaluation delegated to `triageEngine.evaluateRisk`. | PASS |
| **§39** | Live Supabase 13-Column Schema Verification | Live query against `public.referrals` verifies exact 13 columns; `encounter_id` column does not exist on remote table; `status_history` JSONB is used. | PASS |

---

## 3. Regression Test Execution Summary

| Suite | Command | Total Tests | Passed | Failed | Status |
|---|---|---|---|---|---|
| TypeScript Compilation | `npm run ts:check` | N/A | Clean | 0 | Automated test verified. |
| Master System Verification | `node scripts/run_tests.mjs` | 58 | 58 | 0 | Automated test verified. |
| Facility Network Verification | `node scripts/run_facility_tests.mjs` | 25 | 25 | 0 | Automated test verified. |
| Master SIH Cross-Role Loop | `node scripts/test_master_sih_cross_role_loop_e2e.mjs` | 7 | 7 | 0 | Automated test verified. |
| Care Obligations Closed-Loop | `node scripts/test_care_obligations_10_0_e2e.mjs` | 40 | 40 | 0 | Automated test verified. |
| Care Blocker Relational Audit | `node scripts/test_care_blocker_adversarial_e2e.mjs` | 16 | 16 | 0 | Automated test verified. |
| Appointment Offline Concurrency | `node scripts/test_appointment_offline_concurrency_e2e.mjs` | 5 | 5 | 0 | Automated test verified. |
| Doctor Direct Intake | `node scripts/test_doctor_direct_intake_e2e.mjs` | 4 | 4 | 0 | Automated test verified. |
| ASHA Visit Focus Closed-Loop | `node scripts/test_asha_visit_focus_closed_loop_e2e.mjs` | 22 | 22 | 0 | Automated test verified. |

---

## 4. Pending Hardware & Physical Verification Items

The following physical aspects cannot be confirmed via Node.js automated tests or browser simulations and remain pending:
1. Physical Android 15 touch insets and software keyboard avoidance on low-end devices.
2. Sunlight screen readability of triage contrast badges in rural outdoor environments.
3. Acoustic speech clarity and pronunciation of Marathi/Hindi TTS in noisy village settings.
4. Physical 108 dialer intent launch on varied OEM Android ROMs (MIUI, ColorOS, Samsung OneUI).
5. Multi-device simultaneous Bluetooth/WiFi direct peer-to-peer sync offline.
