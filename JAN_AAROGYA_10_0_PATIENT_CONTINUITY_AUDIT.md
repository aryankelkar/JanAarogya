# JAN-AAROGYA 10.0: Patient Continuity & Summary Audit

## 1. Objective

Provide the rural citizen and their family members with a single, clear, respectful view of their health record and care instructions, eliminating confusion and fragmentation.

---

## 2. Patient Experience Architecture

The Patient Experience is structured into three clear tiers:

1. **"YOUR NEXT STEP" (`<PatientNextStepCard />`)**:
   - Single dominant actionable priority card.
   - Answers: WHAT, WHEN, WHERE, WHY.
   - One primary action CTA (e.g. `[ View Details ]`, `[ Check In ]`).
   - If up to date, presents reassuring green status and secondary link to health summary.
2. **"MY HEALTH OVERVIEW" (`<PatientCareSummaryCard />`)**:
   - 3-metric quick-scan grid:
     - Latest Vitals (BP, Blood Glucose, SpO2)
     - Active Medications count
     - Active Referrals status
3. **MEDICATION & CARE SCHEDULE**:
   - Real-time prescription items with frequency, dosage, and duration.
   - Supporting digital prescription documents with direct view modal.
   - Clear audio guidance narration button.

---

## 3. Privacy, Security & Family Profile Integrity

- **Strict Access Control**: Patients can only view documents, prescriptions, and obligations linked to their own patient ID or authorized family member profile.
- **Cross-Account Isolation**: Switching patient profile recalculates obligations and updates the UI instantly.
- **Offline Durability**: All care reminders and prescriptions are stored locally in SQLite WAL and available with zero network connection.

---

## 4. Verification Results

Verified in `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 1, 2, 6, 7, 21, 22, 27, 28, 35):
- Next-step rendering: `PASS`
- Health summary aggregation: `PASS`
- Prescription document linkage: `PASS`
- Cross-patient authorization blocking: `PASS`
