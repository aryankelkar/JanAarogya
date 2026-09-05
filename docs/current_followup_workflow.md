# Jan-Aarogya — Current Follow-Up Workflow Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/storage/repositories/followupRepository.ts`, `careGapRepository.ts`, `CareGapsWorklistScreen.tsx`  

---

## 1. Follow-Up Architecture

Follow-up represents a scheduled clinical check on a patient after an intervention:
- **Table**: `followups` (SQLite and Supabase `public.followups`)
- **Key Columns**: `id`, `patient_id`, `referral_id`, `assigned_asha_id`, `due_date`, `status` (`pending`, `completed`, `missed`), `instructions`, `version`.

### Lifecycle States:
```text
PENDING (Future or due today)
   ├── Completed (Recorded visit / doctor consult closes it)
   └── Missed (Overdue by > 7 days without clinical encounter)
```

---

## 2. Independence from Referral

### Architectural Invariant:
- A follow-up can be scheduled after an ASHA home visit, after a Primary Health Centre doctor consultation, after an investigation, or after a facility referral.
- **Critical Principle**: A future scheduled follow-up remains `pending`. It is **never automatically closed** merely because another unrelated clinical event (such as collecting medicine or viewing a report) occurs.
- Closing a follow-up requires an explicit clinical assessment or progress check.

---

## 3. Care Gaps Integration (`careGapRepository.ts`)

When a patient's care deviates from public-health protocols, the system detects a `CareGap`:
1. **`stalled_referral`**: Referral created > 48 hours ago without patient reaching the hospital.
2. **`missed_followup`**: Follow-up due date elapsed by > 7 days without contact.
3. **`overdue_triage`**: High-risk patient with no recorded clinical check in > 14 days.

The ASHA sees these in the `CareGapsWorklistScreen` to initiate home visits and re-engage the patient.

---

## 4. Gaps in Current Implementation

1. **Lack of Structured Observation Tasks**: The doctor can write text in `followUpNotes`, but cannot dispatch structured tasks (e.g. "Check BP twice daily for 3 days", "Verify fasting glucose").
2. **Lack of Closed Loop Back to Doctor**: When an ASHA performs a follow-up visit, her observations do not route back to the prescribing doctor's inbox for review.
