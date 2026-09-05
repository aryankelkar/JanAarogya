# Closed-Loop Care Coordination: ASHA ➔ Doctor ➔ ASHA Task ➔ Resolution

**Status:** Implemented. Automated test verified.  
**Physical Verification:** Physical Android verification pending. Acoustic Hindi/Marathi TTS verification pending.  
**Last Updated:** 2026-09-05  

---

## 1. Primary Acceptance Scenario

The closed loop represents the end-to-end clinical lifecycle for an acute or chronic condition identified in the community:

```
[ASHA Home Visit]
  │
  ├─ Selects Visit Focus: "Blood Pressure" (BP_NCD)
  ├─ Records Vitals: BP 165/102 mmHg, Pulse 88 bpm
  ├─ Records Symptoms: Severe headache, dizziness
  ├─ Records Access Barriers: No transport available (NO_TRANSPORT)
  │
  ▼
[Clinical CDSS (triageEngine)]
  │
  ├─ Risk Assessment: Tier = HIGH, Score = 35
  ├─ Explanation: "Severe Stage 2 Hypertension: BP is 165/102 mmHg"
  │
  ▼
[Domain Next Action Resolver]
  │
  ├─ Action: DOCTOR_REVIEW
  ├─ Urgency: high
  │
  ▼
[Referral Generation]
  │
  ├─ Creates referral with exact sourceEncounterId and careEpisodeId
  ├─ Syncs to Supabase with metadata embedded in status_history
  │
  ▼
[Doctor Referral Queue & Handoff]
  │
  ├─ Doctor reviews incoming referral
  ├─ Loads exact ASHA Encounter (BP 165/102, headache, transport barrier)
  ├─ Truthful ASHA provenance displayed
  │
  ▼
[Doctor Direct Intake & Consultation]
  │
  ├─ Action: "Intake Patient" ➔ status: "Patient Reached" (Version incremented, audit logged)
  ├─ Action: "Start Consultation" ➔ status: "In Consultation"
  ├─ Formulates Diagnosis: Stage 2 Essential Hypertension
  ├─ Issues Prescription: Amlodipine 5mg OD x 30 days
  ├─ Orders Lab: Serum Creatinine & Electrolytes
  ├─ Creates ASHA Task: "Check BP twice this week" (Linked to Patient, Care Episode, assigned ASHA)
  │
  ▼
[ASHA Daily Worklist]
  │
  ├─ ASHA opens Daily Worklist
  ├─ Sees Doctor Task under "Doctor Tasks / Prescribed Instructions"
  ├─ Taps "+ Record Visit"
  ├─ Navigates with { initialFocus: 'FOLLOWUP', targetTaskId: task.id }
  │
  ▼
[Targeted Follow-up Visit (RecordVitalsScreen)]
  │
  ├─ Screen starts directly in FOLLOWUP focus
  ├─ Displays "What are you following up?" card at top
  ├─ Preselects targeted task (targetTaskId)
  ├─ ASHA records new BP measurement: 136/86 mmHg
  ├─ ASHA submits visit
  │
  ▼
[Zero Blind Auto-Completion Execution]
  │
  ├─ Completes ONLY targetTaskId
  ├─ Unrelated pending tasks remain untouched
  ├─ Unrelated follow-ups remain untouched
  │
  ▼
[Care Episode Reevaluation]
  │
  ├─ Episode updates relational state based on remaining obligations
  ├─ Blocker advances from WAITING_FOR_FOLLOWUP to next blocker or RESOLVED
  └─ Doctor views patient longitudinal progress
```

---

## 2. Invariant Commitments

1. **Presentation vs Logic Separation:**
   `VisitFocus` organizes fields into primary (prominent) and secondary (collapsible under "Additional Measurements"). It contains zero clinical threshold calculations.

2. **Single Clinical Decision Authority:**
   `triageEngine` is the sole evaluator of physiological risk. Neither `RecordVitalsScreen` nor any other UI component computes clinical risk tiers or emergency thresholds.

3. **Pure Domain Next Action Derivation:**
   `resolveNextAction` takes `RiskAssessmentResult` and contextual parameters (visit focus, access barriers, existing obligations) to produce canonical next steps without duplicating risk logic.

4. **Zero Blind Auto-Completion:**
   - Generic visits with no explicit selection complete **0** tasks and **0** follow-ups.
   - Targeted visits complete **only** the selected task or selected follow-up.

5. **Exact Source Encounter Preservation:**
   Referrals carry `{ sourceEncounterId, careEpisodeId, visitFocus }` inside `status_history[0].metadata`, preserving the 13-column remote Supabase schema contract without PGRST204 errors.

6. **Truthful Provenance & Anti-Guessing Guard:**
   Doctor handoff loads the exact source encounter linked by ID. If missing or unindexed, it renders `"ASHA field assessment details unavailable for this referral"` and never falls back to an arbitrary "latest ASHA encounter".

7. **Care Episode Relational Authority:**
   `current_blocker` is dynamically recomputed based on relational child records (Encounters, Referrals, Lab Orders, Prescriptions, Follow-ups, ASHA Tasks). Client-spoofed statuses are rejected.

---

## 3. Test & Verification Evidence

| Step | Verification Mechanism | Status |
|---|---|---|
| ASHA Focus Selection & Vitals Entry | Automated Test Item A, B, C, D | Implemented. Automated test verified. |
| Triage Engine & Next Action Resolver | Automated Test Item F, G, Section 38 | Implemented. Automated test verified. |
| Exact Referral Linkage & Serialization | Automated Test Item L, M, N, Section 35 | Implemented. Automated test verified. |
| Doctor Direct Intake | Automated Test Item R, `test_doctor_direct_intake_e2e.mjs` | Implemented. Automated test verified. |
| Doctor Handoff & Anti-Guessing Guard | Automated Test Item O, P, Q, Section 34 | Implemented. Automated test verified. |
| Doctor ➔ ASHA Task Delegation | Automated Test Item S | Implemented. Automated test verified. |
| ASHA Worklist ➔ FOLLOWUP Mode Navigation | Automated Test Item T | Implemented. Automated test verified. |
| Targeted Task Completion (No Auto-Complete) | Automated Test Item H, I, J, K, U, Section 37 | Implemented. Automated test verified. |
| Care Episode Reevaluation | Automated Test Item V, `test_care_blocker_adversarial_e2e.mjs` | Implemented. Automated test verified. |
| Physical Android Execution | Hardware device | Physical Android verification pending. |
| Acoustic Hindi/Marathi TTS | Hardware speaker | Acoustic Hindi/Marathi TTS verification pending. |
