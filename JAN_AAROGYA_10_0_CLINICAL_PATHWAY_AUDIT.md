# JAN-AAROGYA 10.0: Clinical Pathway & Longitudinal Care Audit

## 1. Executive Summary

Jan-Aarogya 10.0 provides specialized clinical care pathway engines that evaluate longitudinal clinical records to derive proactive care obligations:
1. **Maternal Care Pathway** (Antenatal & Postnatal Care)
2. **Pediatric Care Pathway** (National Immunization Schedule & Growth Monitoring)
3. **Chronic Disease Management** (Hypertension & Type 2 Diabetes NCD Reviews)
4. **Diagnostic Closed-Loop Review**
5. **Medication Adherence Monitoring**

---

## 2. Pathway Specifications

### 2.1 Maternal Care Pathway (`maternalPathwayService.ts`)
- **ANC Schedule**:
  - **ANC 1**: Registration & baseline vitals (within 12 weeks of LMP).
  - **ANC 2**: Second check (14–26 weeks).
  - **ANC 3**: Third check (28–34 weeks).
  - **ANC 4**: Fourth check ($\ge 36$ weeks).
- **Preeclampsia Detection**:
  - Blood pressure $\ge 140/90$ mmHg during pregnancy creates an **urgent preeclampsia clinical obligation**.
- **Postnatal Care (PNC)**:
  - Scheduled checks at 48 hours, 7 days, and 42 days post-delivery.

### 2.2 Pediatric Immunization Pathway (`childPathwayService.ts`)
Tracks the Indian Universal Immunization Programme (UIP):
- **Birth**: BCG + OPV-0 + HepB.
- **6 Weeks**: Pentavalent-1 + OPV-1 + Rota-1.
- **10 Weeks**: Pentavalent-2 + OPV-2 + Rota-2.
- **14 Weeks**: Pentavalent-3 + OPV-3 + Rota-3.
- **9 Months**: Measles/MR-1 + Vitamin A dose 1.
- **16–24 Months**: DPT-Booster-1 + MR-2.
- **5 Years**: DPT-Booster-2.

### 2.3 Chronic Disease (NCD) Pathway (`chronicCareService.ts`)
- **Hypertension**: Triggers mandatory 30-day blood pressure review. If BP $> 140/90$ mmHg, triggers high-priority clinical review within 7 days.
- **Type 2 Diabetes**: Triggers 30-day Fasting Blood Glucose check and 90-day HbA1c review obligation.

### 2.4 Diagnostic Closed-Loop Review (`diagnosticRepository.ts`)
- `RESULT_AVAILABLE` status creates a doctor-assigned obligation (`DIAGNOSTIC_REVIEW`).
- Doctor review with clinical notes transitions order to `REVIEWED` and resolves the obligation.

### 2.5 Medication Adherence (`medicationAdherenceService.ts`)
- Patient reports "stopped" or "adverse reaction" $\rightarrow$ generates immediate ASHA home check and clinician review obligation.

---

## 3. Verification Results

Verified in `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 14, 15, 16, 17, 18, 23):
- Maternal ANC scheduling: `PASS`
- Pediatric UIP tracking: `PASS`
- Chronic disease 30d review: `PASS`
- Diagnostic review loop: `PASS`
- Medication adherence escalation: `PASS`
