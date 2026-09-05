# Test Acceptance Matrix & Adversarial Verification Suite

## 1. Overview & Verification Philosophy
Jan-Aarogya testing follows a zero-compromise approach:
1. **Never claim verified when only statically inspected.**
2. **Automated unit/integration tests** validate state machines, crypto, serialization, and edge cases.
3. **Live Supabase tests** validate real PostgreSQL constraints, foreign keys, RLS policies, and RPC locks.
4. **Adversarial test cases** actively attempt to corrupt state, bypass security, or duplicate resources.

---

## 2. Comprehensive Role-Based Acceptance Matrix

### A. ASHA Worker Workflows
| Test ID | Scenario | Input / Action | Expected Result | Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| `TC-ASHA-01` | Offline Visit Save | Wi-Fi/Mobile OFF; Complete BP screening | Saved to SQLite `encounters` + `vitals`; queued in `sync_queue` | Record visible in Patient Timeline; status "Saved on device" |
| `TC-ASHA-02` | Draft Lifecycle | Start visit, enter 3 vitals, kill app | Draft saved in `visit_drafts`; on reopen prompt "Resume draft?" | All 3 vitals restored with 100% fidelity |
| `TC-ASHA-03` | Draft Discard | Choose "Discard Draft" | Draft removed from `visit_drafts`; form cleared | No orphaned data in SQLite |
| `TC-ASHA-04` | Missing Mandatory Vitals | Submit screening with missing BP systolic | Validation blocks submission | Red border on input, screen announces missing required field |
| `TC-ASHA-05` | Red Flag Risk Elevation | Enter BP 190/120 + severe headache | `riskEngine` returns `EMERGENCY` | Emergency protocol card appears; 108 ambulance prompt triggered |
| `TC-ASHA-06` | Direct Doctor Referral | Tap "Refer to Doctor" from patient profile | Direct referral form opens without forcing full assessment | Referral created with `care_episode_id` linked |
| `TC-ASHA-07` | Doctor Task Execution | Tap Doctor Task: "Home BP check on Day 3" | Form opens with prefilled context; saves observation | Task marked `COMPLETED`; update enqueued for doctor |

### B. Doctor Workflows
| Test ID | Scenario | Input / Action | Expected Result | Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| `TC-DOC-01` | Direct Walk-in Intake | Patient arrives with no prior referral; tap "Start Intake" | Consultation workspace opens; `care_episode` initiated | Doctor can prescribe/diagnose without referral pre-condition |
| `TC-DOC-02` | Referral Intake Bypass | Patient arrives with referral in `CREATED` status | Direct intake transitions referral `PATIENT_REACHED` -> `IN_CONSULTATION` | No administrative blocking; clinical notes accessible |
| `TC-DOC-03` | Investigation Ordering | Order CBC + HbA1c during consultation | Records created in `diagnostic_orders`; care obligation emitted | Orders appear in ASHA coordination view and Patient summary |
| `TC-DOC-04` | Lab Result Review | Doctor opens "Pending Lab Reviews"; reviews HbA1c 9.4% | Doctor selects "Adjust Rx" and enters Metformin dosage | Order status -> `DOCTOR_REVIEWED` -> `ACTIONED` |
| `TC-DOC-05` | Assign ASHA Task | Consultation completion -> Assign Task: "Symptom check" | `asha_tasks` record created with `due_at` = +3 days | Task syncs to assigned ASHA's "Doctor Tasks" tab |

### C. Chemist & Dispensing Workflows
| Test ID | Scenario | Input / Action | Expected Result | Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| `TC-CHM-01` | Full Dispensing | Prescribed: 30 tab Paracetamol; Stock: 100 | Dispense 30 tab via `dispense_prescription_medicine` RPC | Stock -> 70; Rx item status -> `DISPENSED`; obligation resolved |
| `TC-CHM-02` | Partial Dispensing | Prescribed: 30 tab; Stock: 10; Dispense: 10 | Stock -> 0; Rx item status -> `PARTIAL`; remaining = 20 | Obligation `obl_rx_<id>_item_0` created with balance 20 |
| `TC-CHM-03` | Insufficient Stock | Stock: 5; Attempt to dispense: 20 | RPC rejects with error: `Insufficient stock` | Zero stock deducted; transaction rolled back cleanly |
| `TC-CHM-04` | Duplicate Dispensing | Tap "Confirm Dispense" button twice within 100ms | Idempotency key prevents second call | Stock deducted exactly once; single dispensing record |

### D. Patient Experience Workflows
| Test ID | Scenario | Input / Action | Expected Result | Pass Criteria |
| :--- | :--- | :--- | :--- | :--- |
| `TC-PAT-01` | Care Summary Display | Patient logs in with ID + PIN | Clean summary: "What to do", "Doctor advice", "Next visit" | Zero database IDs, UUIDs, or sync terms displayed |
| `TC-PAT-02` | Medication Tracker | View active prescription | Shows dispensed medicines and remaining balance | Displays clear visual pill schedule (Morning/Afternoon/Night)|
| `TC-PAT-03` | Diagnostic Progress | View pending blood test | Shows "Scheduled for tomorrow at SDH Baramati" | Human-readable explanation; no raw lab code |

---

## 3. Adversarial & Security Verification Suite

| Test ID | Adversarial Vector | Attack / Edge Case Action | Required Defensive Behavior |
| :--- | :--- | :--- | :--- |
| `TC-ADV-01` | **Referral Destination Mismatch** | Tamper client payload so `to_facility_id` differs from user selection | Client validation and database trigger reject payload; transaction aborts |
| `TC-ADV-02` | **Orphaned Child Record** | Dispatch prescription referencing non-existent `encounter_id` | Sync engine detects missing parent; sets status `DEPENDENCY_BLOCKED` (no synthetic parent created) |
| `TC-ADV-03` | **Concurrent Dispense Race** | Two chemists attempt to dispense last 10 tablets simultaneously | PostgreSQL `FOR UPDATE` row lock blocks second transaction until first commits; second receives `INSUFFICIENT_STOCK` |
| `TC-ADV-04` | **Cross-Patient Data Leak** | Patient A requests `/rest/v1/prescriptions?patient_id=eq.PatientB` | Supabase RLS returns 0 rows (HTTP 200 with empty array); zero unauthorized data leaked |
| `TC-ADV-05` | **Unauthorized PIN Reset** | Chemist sends RPC `admin_reset_patient_pin` | RPC checks caller role; rejects with `PERMISSION_DENIED` |
| `TC-ADV-06` | **Offline Sync Idempotency** | Client sends identical outbox batch twice after network timeout | Primary key conflict targets use `DO NOTHING` or version check; zero duplicate rows created |
| `TC-ADV-07` | **Fake UI Security Bypass** | Attacker flips client store `role = 'DOCTOR'` on Chemist device | Client can navigate to screen, but all Supabase queries fail with RLS 403 / 0 rows; zero clinical data exposed |
