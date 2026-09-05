# Jan-Aarogya — ASHA Visit Focus Behavior Matrix

**Document Version:** 1.0  
**Context:** SIH Problem Statement 26133 — Community Health Visit Focus Specifications  
**Authoritative Source:** Jan-Aarogya Clinical & Field Protocols  

---

## 1. Overview & Architectural Principles

The Visit Focus selector is **not** cosmetic; it is an active clinical workflow controller. When an ASHA selects a Visit Focus:
1. It establishes the structured `visit_focus`, `care_program`, and `primary_care_need` on the canonical `encounters` and `care_episodes` records.
2. It reconfigures the input form so that primary, relevant physiological parameters and symptoms are prominently highlighted, while secondary fields are collapsed or de-emphasized.
3. It retains entered data across focus changes (no silent clinical data loss).
4. It strictly enforces non-diagnostic protocol guidance: the system advises and recommends, but never diagnoses conditions (e.g. no "Hypertension confirmed" or "Diabetes diagnosed").
5. The underlying storage remains canonical and normalized in `encounters`, `vitals`, `symptoms`, `access_barriers`, and `risk_assessments`.

---

## 2. Comprehensive 9-Focus Matrix

| Focus Key | Refined Non-Diagnostic Label | Care Program | Primary Measurements | Secondary Measurements | Relevant Priority Symptoms | Warning Signs / Red Flags | Advisory CDSS Output Scope | Derived Next Action Options |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GENERAL` | General wellness & vitals | `GENERAL` | Systolic BP, Diastolic BP, Pulse, SpO2, Temp (°F/°C), RBS (optional) | Repeat BP | Common reported symptoms, general fatigue, body ache | Chest pain, breathlessness, cyanosis, convulsions | Non-diagnostic physiological triage (Normal, Elevated, High, Emergency) | Community Health Monitoring, Doctor Review, Facility Referral, Emergency Escalation |
| `BP_NCD` | BP assessment & monitoring | `NCD` | Systolic BP, Diastolic BP, Pulse, Repeat BP (5m rest) | SpO2, Temperature | Severe headache, dizziness, chest discomfort, breathlessness, blurred vision, weakness | BP ≥180/120, chest pain radiating to arm/jaw, acute speech/facial weakness | Protocol guidance: "Today's BP readings are elevated. Doctor review recommended." (NEVER "Hypertension diagnosed") | Community Monitoring, Doctor Review, Urgent Referral, Emergency Escalation |
| `DIABETES` | Glucose assessment | `NCD` | Random Blood Sugar (RBS mg/dL), Meal Timing Context | Pulse, BP, Weight | Excessive thirst (polydipsia), frequent urination (polyuria), excess fatigue, blurred vision, slow-healing wounds | RBS ≥350 mg/dL or ≤50 mg/dL with altered sensorium | Protocol guidance: "Blood glucose reading requires clinical evaluation by a physician." | Community Monitoring, Doctor Review, Facility Referral, Emergency Escalation |
| `FEVER` | Fever & symptom assessment | `INFECTIOUS_DISEASE` | Temperature (°F/°C), Fever Duration (Days), Pulse | SpO2, BP | Chills, severe headache, body ache, nausea/vomiting, diarrhea, skin rash, joint pain | Temp ≥104°F, persistent vomiting, petechial rash, neck stiffness, confusion | Protocol guidance: "Acute febrile episode requires medical evaluation and possible lab testing." | Community Monitoring, Doctor Review, Facility Referral, Emergency Escalation |
| `RESPIRATORY` | Respiratory assessment | `INFECTIOUS_DISEASE` | SpO2 (%), Pulse, Temperature, Respiratory Rate | BP | Cough duration, breathlessness, chest discomfort, wheezing/stridor, sputum production | SpO2 <90% (Critical hypoxemia), respiratory rate ≥35, severe chest indrawing | Protocol guidance: "Low oxygen levels / respiratory distress detected. Urgent clinician review required." | Routine Monitoring, Doctor Review, Facility Referral, Emergency Escalation |
| `MATERNAL` | Pregnancy & maternal follow-up | `MATERNAL` | BP, Pulse, Weight (kg), Gestational Weeks Context | Temperature, SpO2 | Severe headache, visual disturbances, severe abdominal pain, excessive swelling | Vaginal bleeding, severe epigastric pain, convulsions (suspected eclampsia), reduced fetal movement | Protocol guidance: "High-risk pregnancy warning sign reported. Direct ANC facility review required." | Routine ANC Monitoring, Doctor Review, Urgent Facility Referral, Emergency Escalation |
| `CHILD` | Child wellness & screening | `CHILD` | Temperature, Respiratory Rate, Feeding/Appetite status, Child Age Context | SpO2, Pulse, Weight | Fever, persistent cough, vomiting everything, diarrhea, lethargy/weakness | Inability to feed/drink, convulsions, chest indrawing, stridor at rest, severe dehydration | Protocol guidance: "Pediatric protocol red flags detected. Immediate medical officer review recommended." | Routine Child Monitoring, ASHA Follow-up, Doctor Review, Emergency Escalation |
| `FOLLOWUP` | Review an existing care plan | Inherited from active episode or `GENERAL` | Targets the specific prescribed task (e.g. BP re-check, symptom check) | Focus-specific based on source doctor task | Adherence to prescribed medicines, new or worsening symptoms | Deterioration from prior baseline, medication side-effects, new red-flags | Evaluates progress against prior baseline and targets task completion | Task Completed / Progress Recorded, Further Doctor Review, Emergency Escalation |
| `OTHER` | Record another health concern | `OTHER` | Temperature, Pulse, BP (as baseline) | SpO2, Blood Glucose | Free-form structured symptom selection, patient-reported concern description, duration | Any physiological red flag (e.g. shock BP, severe hypoxia, chest pain) | Protocol-guided triage based on actual physiological and symptom inputs | Community Monitoring, Doctor Review, Facility Referral, Emergency Escalation |

---

## 3. Focus-Specific UI Behavior & Progressive Disclosure

### 3.1 Adaptive Sectioning
- **Primary Section:** Renders inputs directly relevant to the selected focus in high-contrast, large touch-target cards.
- **Secondary / Expandable Section:** Measurements that are non-primary for this focus are grouped in a compact collapsible accordion titled `"Additional Measurements"` so they are accessible when needed without cluttering the screen.
- **Child Health Mode:** De-emphasizes adult reference ranges and BP; highlights age, temperature, breathing effort, and feeding status.
- **Maternal / ANC Mode:** Integrates gestational age context and maternal warning sign checklist with standard vitals.
- **Post Follow-up Mode:** Instead of a generic blank form, the top section loads and presents **Open Care Obligations & Doctor Tasks** for the patient. The ASHA selects the specific task being fulfilled, reviews doctor instructions, and records the targeted follow-up observations.

### 3.2 Data Preservation Invariant
When the ASHA switches from one focus to another (e.g. `BP_NCD` -> `FEVER`):
- All previously entered numerical values (`systolicBp`, `diastolicBp`, `temperature`, `spO2`, etc.) remain safely preserved in component state.
- If a value moves from the primary section to the secondary section, it remains populated and visible within the `"Additional Measurements"` section.
- Zero clinical data is discarded or cleared upon focus change.

---

## 4. Derived Next Action Rule Engine

The Next Action card on the visit screen is dynamically derived according to clinical priority:
1. **Tier 1 (Priority 100) — Emergency Escalation:**
   Triggered if `triageAssessment.tier === 'emergency'` or red-flag symptoms present (e.g. SpO2 < 90%, BP ≥ 180/120, convulsions). Dominant CTA: `[ Emergency Escalation ]` / `[ Emergency Protocol ]`. Normal referral is replaced by the emergency pathway.
2. **Tier 2 (Priority 75) — Doctor Review / Facility Referral:**
   Triggered if `triageAssessment.tier === 'high'` or severe symptoms/vital anomalies exist. Dominant CTA: `[ Refer to Doctor ]`.
3. **Tier 3 (Priority 50) — ASHA Task / Care Plan Review:**
   Triggered if in `FOLLOWUP` focus or moderate risk where an active task is being completed or follow-up scheduled. Dominant CTA: `[ Save & Update Task ]`.
4. **Tier 4 (Priority 25) — Community Health Monitoring:**
   Triggered if all parameters are within normal limits and no red flags exist. Dominant CTA: `[ Done / Save Record ]`.
