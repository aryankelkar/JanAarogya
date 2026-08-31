# JAN-AAROGYA 8.0: NAVIGATION & CLINICAL UX ERGONOMICS AUDIT
## Role-Based Route Flows, Back Stack Integrity, Touch Ergonomics & Multilingual Accessibility

**Execution Date**: August 30, 2026  
**Auditor**: Lead Mobile UX & Accessibility Specialist (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §12, Design.md §5, §16, WCAG 2.1 AA Standards  

---

## 1. Verified Role-Based User Navigation Flows

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                              VERIFIED ROLE ROUTE FLOWS                                                  |
|                                                                                                                         |
|  [CITIZEN PATIENT]                                                                                                      |
|  Login -> CareJourney (Family Selector) -> Referrals -> Reminders -> Profile -> Back to CareJourney                    |
|                                                                                                                         |
|  [ASHA FRONTLINE WORKER]                                                                                                |
|  Login -> PatientsList (PatientRegistry) -> CareJourneyDetail -> RecordVitalsDetail (Save) -> Back ->                   |
|  CreateReferralDetail (Save) -> Back -> RegisterPatient -> CareGaps -> Profile                                         |
|                                                                                                                         |
|  [MEDICAL OFFICER / DOCTOR]                                                                                             |
|  Login -> ConsultQueue (DoctorQueue) -> ConsultationWorkspace -> TeleconsultDetail -> WriteRxDetail ->                 |
|  Back -> ReferralTracking -> ConsultQueue (Nested) -> Profile                                                           |
|                                                                                                                         |
|  [ADMINISTRATOR]                                                                                                        |
|  Login -> AdminOverview -> AdminUsers -> UserDetails -> CreateDoctor -> CreateASHAWorker ->                             |
|  CreatePatient -> FacilityManagement -> CatchmentManagement -> SystemHealth -> AuditLog -> AdminProfile                 |
+-------------------------------------------------------------------------------------------------------------------------+
```

### Back Stack Invariants Enforced:
1. **Logical Previous Context**: Back navigation always pops exactly 1 screen to the parent context without resetting root state.
2. **Double-Tap Protection**: Navigation callbacks are debounced to prevent duplicate stack entries from rapid tapping.
3. **Autosaved Draft Reassurance**: Exiting the consultation workspace prompts the user that their draft is safely retained in SQLite.

---

## 2. Frontline Rural UX Ergonomics

Field conditions in rural Maharashtra (bright sunlight, 2G connectivity, one-handed operation, varied digital literacy) demand strict ergonomic standards:

| Ergonomic Parameter | Standard Enforced | Implementation in Jan-Aarogya 8.0 | Status |
| :--- | :--- | :--- | :---: |
| **Minimum Touch Target** | $\ge 44 \times 44\text{ pt}$ | All buttons, chips, and icons enforce `minHeight: 48` or `hitSlop` padding | **PROVEN** |
| **Single Dominant CTA** | 1 Primary Action per screen | Primary action rendered in distinct primary color at bottom footer | **PROVEN** |
| **Outdoor Contrast Ratio** | WCAG 2.1 AA ($\ge 4.5:1$) | Dark charcoal text on high-contrast white/emerald surfaces | **PROVEN** |
| **Progressive Disclosure** | Avoid cognitive overload | Accordion sections collapse completed stages into 1-line edit badges | **PROVEN** |
| **Sentence Case Copy** | Natural human language | All headers and labels use readable sentence case without all-caps shouting | **PROVEN** |

---

## 3. Multilingual Localization & Viewport Matrix

Zero string truncation, layout clipping, or untranslated fallback keys across 3 languages and 5 target viewports:

| Viewport Dimension | Typical Device Target | English (EN) | Hindi (HI) | Marathi (MR) | Status |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **360 x 800** | Budget Android (Redmi 9A, Samsung A03) | Pass | Pass | Pass | **VERIFIED** |
| **390 x 844** | Standard Mobile (iPhone 13/14, Pixel 7a) | Pass | Pass | Pass | **VERIFIED** |
| **412 x 915** | Large Mobile (Samsung S23+, Pixel 8 Pro) | Pass | Pass | Pass | **VERIFIED** |
| **768 x 1024** | Frontline Tablet (iPad, Lenovo Tab M10) | Pass | Pass | Pass | **VERIFIED** |
| **1280 x 800** | PHC Doctor Desktop / Chromebook | Pass | Pass | Pass | **VERIFIED** |
