# Jan-Aarogya — Target ASHA Independent Workflow Specification

**Document Version**: 2.0  
**Status**: Approved Specification  

---

## 1. Core Paradigm: ASHA Independence

**ASHA does not need a doctor or referral to perform every action.**

Referral is **not** the default workflow. Referral is a **situation-dependent escalation mechanism**.

```text
                               ASHA
                                 │
                   Independent Community Health Work
                                 │
                   Assessment / Screening / Vitals
                                 │
                     Deterministic Decision Support
                                 │
               ┌─────────────────┴─────────────────┐
               ▼                                   ▼
      Local Monitoring                     Doctor Review
               OR                                  OR
      Medical Investigation                Teleconsultation
               OR                                  OR
      Facility Referral                   Emergency Escalation
```

---

## 2. "Record Patient Visit" — Progressive Disclosure Flow

When ASHA selects **"Record Patient Visit"**, she is greeted by:

### Step 1: Initial Care Need Selection
> **"What are you checking today?"**

Options:
1. **General Health Check** (Basic vitals, overall health assessment)
2. **Blood Pressure / NCD Screening** (Repeat BP protocol, lifestyle counseling)
3. **Diabetes Screening** (Fasting/random glucose, symptoms of polyuria/polydipsia)
4. **Fever / Common Symptoms** (Temperature, symptom duration, malaria/dengue screening)
5. **Respiratory Symptoms** (SpO2, respiratory rate, cough duration >2 weeks)
6. **Maternal Care** (ANC milestone, weight, BP, fetal movement, iron tablet compliance)
7. **Child Health** (Pediatric immunization status, growth check, fever/diarrhea)
8. **Follow-up Visit** (Review doctor's discharge instructions or medication compliance)
9. **Other Supported Assessment**

### Step 2: Progressive Input Sections (Rendered conditionally based on selection)
1. **Patient-Reported**:
   - Reason for visit
   - Symptoms, duration, and patient-reported severity (Mild, Moderate, Severe)
2. **Observations & Measurements**:
   - Only relevant fields shown (e.g. BP & Pulse for NCD check; Temp & Symptoms for Fever)
   - Real-time physiological range validation (prevents impossible values like BP 999)
3. **Screening Protocol Questions**:
   - Protocol-specific checklists (e.g. TB screening: cough >2 weeks, night sweats, weight loss)
4. **Structured Red Flags**:
   - Chest pain, severe breathlessness, convulsions, altered consciousness, heavy bleeding
5. **ASHA Contextual Notes**:
   - Free-text observations on home environment or social factors

---

## 3. Strict Clinical Semantics (Zero Blurring)

The UI and reports must **never confuse**:
- **Patient-Reported**: What the citizen says (e.g. "Severe headache for 2 days")
- **Observed / Measured**: Objective physiological readings (e.g. "BP: 190/115 mmHg")
- **System Decision Support**: Protocol calculations (e.g. "Stage 2 Hypertension detected — Medical Review Recommended")
- **Doctor Diagnosis**: Professional clinical verdict (Only doctors diagnose conditions)

---

## 4. Structured Next Action Recommendations

Based on `riskEngine.ts`, the system outputs a transparent recommendation with clinical rationale:

| Tier | Recommended Next Action | UI Explanation Example |
| :--- | :--- | :--- |
| **LOW** | `LOCAL_MONITORING` | "All recorded vital signs are within normal limits. Continue routine home health monitoring." |
| **MODERATE**| `DOCTOR_REVIEW` / `TELECONSULT` | "Blood pressure is mildly elevated (145/92 mmHg). Schedule teleconsultation or review at PHC within 3 days." |
| **HIGH** | `FACILITY_REFERRAL` | "High blood pressure (168/104 mmHg) with reported persistent headache. Urgent doctor review recommended within 24 hours." |
| **EMERGENCY**| `EMERGENCY_ESCALATION` | "RED FLAG: Critical hypoxemia (SpO2 88%). Immediate escalation to Emergency Facility required." |

---

## 5. Direct Doctor Referral Shortcut

If a patient clearly requires medical evaluation (e.g. deep cut, fracture, obvious illness), the ASHA can tap **"Refer to Doctor" directly**:
- Reason for referral
- Urgency (Routine, Urgent, Emergency)
- Select destination facility
- **Does not force** ASHA through an unnecessary full-battery vitals form. Any previously recorded vitals are automatically attached via `source_encounter_id`.

---

## 6. Offline Persistence & Draft Recovery

- Field visits execute 100% offline.
- Data saves immediately in an atomic SQLite transaction.
- Interrupted visits are saved to `visit_drafts` with debounced autosave (800ms) and prompt to resume when reopening the patient record.

---

## 7. ASHA "Today's Work" Prioritization

The ASHA home screen displays a concise, prioritized worklist:
1. **Emergency / High-Risk Alerts** (Immediate attention needed)
2. **Overdue Tasks Assigned by Doctor** (e.g. "Repeat BP for Ramesh")
3. **Overdue Follow-ups** (Post-consultation reviews)
4. **Pending Diagnostic Tests** (Coordination required)
5. **Active Referrals Tracking** (Has patient reached the hospital?)
6. **Routine Visits Due** (Immunization or ANC visits)
