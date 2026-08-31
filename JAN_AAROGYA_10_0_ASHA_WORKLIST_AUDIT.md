# JAN-AAROGYA 10.0: ASHA Daily Worklist Audit

## 1. Executive Summary

Community health workers (ASHAs) require an actionable daily worklist rather than a static list of registered patients. In Jan-Aarogya 10.0, the **ASHA Daily Worklist** transforms registered patients into a structured daily itinerary grouped by village catchment, urgency, and due time.

---

## 2. Worklist Features & Grouping Architecture

1. **Village-Centric Grouping**:
   - Work items are grouped by village catchment (e.g. *Village Khed*, *Village Kashele*).
   - Enables geographic batching so the ASHA can plan home visits efficiently.
2. **Priority & Urgency Sorting**:
   - Within each village, tasks are ordered by clinical urgency:
     - `EMERGENCY` (e.g., severe gestational hypertension, emergency triage)
     - `URGENT` (e.g., missed pediatric immunization, elevated BP)
     - `OVERDUE` (e.g., 3 days overdue follow-up)
     - `TODAY` (routine scheduled checkups)
3. **Single Dominant Action**:
   - Each task card features ONE clear action button: `[ + Record Visit ]`.
   - Pressing the button launches the structured vitals & encounter workflow for that patient.
4. **Clean Zero-State**:
   - When all field visits for the day are finished, displays a reassuring green completion state: *"All Field Visits Completed"*.

---

## 3. Catchment Security & Data Privacy

- The ASHA's worklist strictly filters patient records to the ASHA's assigned geographic villages.
- Data from neighboring PHCs or unassigned villages is excluded from the active worklist query.

---

## 4. Verification Results

Verified in `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 13, 14, 15, 16):
- Catchment isolation: `PASS`
- Village grouping and ordering: `PASS`
- Action dispatch: `PASS`
