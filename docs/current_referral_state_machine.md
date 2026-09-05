# Jan-Aarogya — Current Referral State Machine Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/features/referral/services/referralStateMachine.ts`, `referralRepository.ts`, `DoctorReferralQueueScreen.tsx`  

---

## 1. Canonical State Transitions in `referralStateMachine.ts`

```text
               ┌─────────────┐
               │   Created   │
               └──────┬──────┘
                      │
        ┌─────────────┼─────────────────────────┐
        ▼             ▼                         ▼
   ┌─────────┐   ┌──────────┐         ┌───────────────────┐
   │ Routed  │   │ Accepted │         │  Patient Reached  │ (Direct Intake)
   └────┬────┘   └────┬─────┘         └─────────┬─────────┘
        │             │                         │
        └─────────────┼─────────────────────────┘
                      ▼
             ┌─────────────────┐
             │ In Consultation │
             └────────┬────────┘
                      │
                      ▼
         ┌───────────────────────────┐
         │   Consultation Completed  │
         └────────────┬──────────────┘
                      │
                      ▼
          ┌───────────────────────┐
          │   Treatment Recorded  │
          └───────────┬───────────┘
                      │
                      ▼
               ┌─────────────┐
               │  Completed  │
               └─────────────┘
```

### Transition Legality Map
```typescript
const VALID_TRANSITIONS: Record<ReferralStatus, ReferralStatus[]> = {
  Created: ['Routed', 'Accepted', 'Patient Reached', 'In Consultation', 'Cancelled'],
  Routed: ['Accepted', 'Patient Reached', 'In Consultation', 'Rejected', 'Cancelled'],
  Accepted: ['Patient Reached', 'In Consultation', 'Cancelled'],
  'Patient Reached': ['In Consultation', 'Cancelled'],
  'In Consultation': ['Consultation Completed', 'Consulted', 'Treatment Recorded', 'Treatment', 'Follow-up', 'Completed'],
  'Consultation Completed': ['Treatment Recorded', 'Treatment', 'Follow-up', 'Completed'],
  'Treatment Recorded': ['Follow-up', 'Completed'],
  Consulted: ['Treatment', 'Follow-up', 'Completed'],
  Treatment: ['Follow-up', 'Completed'],
  'Follow-up': ['Completed', 'In Consultation'],
  Completed: [],
  Rejected: [],
  Cancelled: [],
};
```

---

## 2. Direct Intake Evaluation

### Code Reality:
- The transition table in `referralStateMachine.ts` permits jumping directly from `Created` to `Patient Reached` or `In Consultation`.
- However, `DoctorReferralQueueScreen.tsx` currently filters out or sorts referrals such that unrouted referrals may be deprioritized.
- More crucially, `consultationService.ts` strictly requires a `referralId`. If a patient arrives at a Primary Health Centre directly without an ASHA referral, the doctor has no way to start a consultation.

---

## 3. Destination Immutability Rule

When a referral is created from the facility discovery screen (`FacilityMatchScreen.tsx`), the destination facility ID is selected:
```typescript
to_facility_id: selectedFacility.id
```
### Invariant Verification:
1. Destination facility cannot be altered without an explicit `redirected_by` audit record (`redirect_reason` required).
2. The destination facility must remain identical across the ASHA referral record, doctor consultation queue, and patient timeline.
3. Fallback or synthetic default facilities are strictly prohibited.
