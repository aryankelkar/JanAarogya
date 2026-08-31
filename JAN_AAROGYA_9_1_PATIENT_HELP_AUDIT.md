# JAN-AAROGYA 9.1: PATIENT POST-VISIT HELP & CARE CONTINUITY AUDIT
## Guidance Sequence, Data-Driven Contact Architecture & Emergency Separation

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §13, Decisions.md, Clinical Governance Specs  

---

## 1. The 3-Step Patient Experience Sequence

To maximize patient understanding and avoid confusion after a clinic visit, the screen guides the patient through three distinct logical steps:

$$\text{1. Understand Prescription} \longrightarrow \text{2. What Should I Do Now?} \longrightarrow \text{3. Need Help After Visit?}$$

```
+-----------------------------------------------------------------------------------------+
|                              PATIENT POST-VISIT INTERFACE                               |
|                                                                                         |
|  1. STRUCTURED PRESCRIPTION                                                             |
|     • Amlodipine 5mg — 1 tablet daily morning x 30 days                                 |
|     • [ View Original Prescription Document › ] (Opens zoomable clinical viewer)        |
|                                                                                         |
|  2. YOUR NEXT STEP                                                                      |
|     "Take your prescribed medicines on time. Review your blood pressure on 06 Sep 2026." |
|                                                                                         |
|  3. NEED HELP AFTER YOUR VISIT? (FACILITY HELP DESK)                                    |
|     • Facility: Karjat Sub-District Hospital                                            |
|     • Help Desk: 02148-222040                                                           |
|     • [ Call Facility Help Desk ]                                                       |
|                                                                                         |
|  4. EMERGENCY SEPARATION                                                                |
|     "For chest pain, breathlessness, or acute worsening, call 108 immediately."         |
|     • [ 🚨 Call 108 Ambulance ]                                                         |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Zero-Fabrication Contact Data Architecture

| Rule | Enforcement |
| :--- | :--- |
| **No Hardcoded Numbers** | All phone numbers resolve dynamically from `facilities.phone` via `facilityRepository.getFacilityContact()` |
| **No Personal Doctor Numbers** | The doctor's personal phone number is strictly shielded; only institutional help desk numbers are presented |
| **Missing Phone Fallback** | If a facility has no verified phone number, the UI displays *"Please visit the health facility help desk directly"* without inventing a number |
| **Native Dial Confirmation** | Tapping `[ Call ]` displays a native alert confirmation dialog with the facility name and number before dispatching `Linking.openURL('tel:...')` |

---

## 3. Strict Emergency 108 Separation

Routine post-visit questions (e.g. *"Should I take this medicine before or after breakfast?"*) must never be routed through emergency channels, and acute medical emergencies must never be delayed by routine help desk queues.

- **Routine Queries**: Handled via Facility Help Desk (`fac_karjat_sdh.phone`).
- **Acute Life-Threatening Emergencies**: Prominently separated with dedicated red emergency banner linking directly to `tel:108` (Maharashtra EMS).
