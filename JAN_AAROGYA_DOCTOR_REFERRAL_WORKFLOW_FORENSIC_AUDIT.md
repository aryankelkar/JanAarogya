# JAN-AAROGYA: DOCTOR REFERRAL WORKFLOW FORENSIC AUDIT

**Domain**: Doctor Referral Queue, Direct Intake & Fallback Routing  
**Version**: 13.0 Forensic Audit  
**Date**: 2026-09-01  

---

## 1. Forensic Audit of Disappearing Referral Bug

### Root Cause Analysis:
1. **Query Filter Mismatch**: In previous versions, `getDoctorQueue` filtered exclusively on `to_facility_id = doctorFacilityId`. When an ASHA created an unrouted referral (`to_facility_id = null`), doctors at destination hospitals could not view it in incoming worklists unless looking under unrouted queues.
2. **Post-Routing Filter Departure**: When a doctor routed a referral to another facility (e.g. `Baramati SDH`), the referral appropriately left the active incoming queue of `Karjat SDH` to avoid clogging the triage queue. However, if the doctor routed within their own facility, a status transition mismatch in legacy triggers previously caused synchronization rejection.
3. **Supabase Trigger Rejection**: Supabase's `validate_referral_transition()` trigger previously only permitted `Created -> Accepted` and threw an exception on `Created -> Routed` or `Created -> Patient Reached`.
4. **Resolution**:
   - `getDoctorQueue` unified with `to_facility_id = ? OR to_facility_id IS NULL OR from_facility_id = ?`.
   - Supabase trigger upgraded to permit all canonical transitions (`Created -> Routed`, `Created -> Patient Reached`, `Routed -> Patient Reached`).
   - Unified reactive event bus (`referralRepository.subscribe`) immediately updates UI counters and lists on every mutation.

---

## 2. Action Flow & State Matrix

| Current State | Referral Location | Primary Action | Target State | Secondary Action(s) |
| :--- | :--- | :--- | :--- | :--- |
| **Created** | At Doctor's Facility | **[ Start Patient Intake ]** | `Patient Reached` | `[ Route to Facility ]` |
| **Created** | Unrouted / Other Facility | **[ Route to Facility ]** | `Routed` | `[ Start Patient Intake ]` (if patient arrived) |
| **Routed** | Destination = Current Facility | **[ Start Patient Intake ]** | `Patient Reached` | `[ Re-Route Facility ]`, `[ Reject ]` |
| **Accepted** | Claimed by Doctor | **[ Start Consultation ]** | `In Consultation` | `[ Confirm Arrival ]` |
| **Patient Reached** | Physical Arrival Confirmed | **[ Start Consultation ]** | `In Consultation` | — |
| **In Consultation** | Active Clinical Visit | **[ Continue Consultation ]**| `In Consultation` | — |
| **Follow-up** | Scheduled Post-Care | **[ Mark Care Completed ]** | `Completed` | `[ Re-open Consultation ]` |
| **Completed** | Case Closed | *None* | `Completed` | — |

---

## 3. Data Attribution Invariants

Every referral state change captures:
- `referral_id`: Canonical immutable ID.
- `patient_id`: Canonical patient link.
- `actor_id` & `actor_role`: Attributable clinician.
- `facility_id`: Physical facility context.
- `version`: Monotonically increasing version counter for Optimistic Concurrency Control (OCC).
- `audit_event`: Normalized record in `audit_events` and `referral_status_history`.
