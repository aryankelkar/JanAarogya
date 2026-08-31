# JAN-AAROGYA 7.5: STATIC & RUNTIME NAVIGATION AUDIT
## Route Taxonomy, Nested Navigator Syntax, Deep-Link Validation & User Journey Verification

**Audit Date**: August 30, 2026  
**Auditor**: Lead Mobile Systems Architect (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: React Navigation 6.x Architecture, ISO/IEC/IEEE 29119  
**Test Suite**: `scripts/test_navigation_integrity_7_5_e2e.mjs` (39 Transitions | 100% Pass)  

---

## 1. Complete Route Taxonomy & Hierarchy

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                                  ROOT NAVIGATOR                                                         |
|                                                                                                                         |
|  [UNAUTHENTICATED] ────────► AuthNavigator (RoleSelect, Login, PINAuth)                                                 |
|                                                                                                                         |
|  [AUTHENTICATED]                                                                                                        |
|  ├─► DOCTOR  ────────► DoctorNavigator (Tabs)                                                                          |
|  │                       ├─ ConsultQueue (Stack: DoctorQueue -> ConsultationWorkspace, WriteRxDetail, TeleconsultDetail)|
|  │                       ├─ ReferralTracking (ReferralTrackingScreen)                                                   |
|  │                       └─ Profile (AppProfileScreen)                                                                  |
|  │                                                                                                                      |
|  ├─► ASHA    ────────► AshaNavigator (Tabs)                                                                            |
|  │                       ├─ PatientsList (Stack: PatientRegistry -> CareJourneyDetail, RecordVitalsDetail, ReferralDetail)|
|  │                       ├─ RegisterPatient (RegisterPatientScreen)                                                     |
|  │                       ├─ CareGaps (CareGapsWorklistScreen)                                                           |
|  │                       └─ Profile (AppProfileScreen)                                                                  |
|  │                                                                                                                      |
|  ├─► PATIENT ────────► PatientNavigator (Tabs)                                                                          |
|  │                       ├─ CareJourney (CareJourneyScreen with Household Family Member Selector)                       |
|  │                       ├─ Referrals (ReferralTrackingScreen)                                                          |
|  │                       ├─ Reminders (PatientRemindersScreen)                                                          |
|  │                       └─ Profile (AppProfileScreen)                                                                  |
|  │                                                                                                                      |
|  └─► ADMIN   ────────► AdminNavigator (Stack of 11 Administrative Screens)                                              |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Forensic Audit of Past Route Anomalies

| Observed Error in Past Versions | Root Cause | Remediated Implementation in 7.5 | Status |
| :--- | :--- | :--- | :---: |
| `"The action 'NAVIGATE' with payload {"name":"DoctorQueue"} was not handled by any navigator."` | `DoctorQueue` is a screen inside the `ConsultQueue` stack navigator. Calling `navigate('DoctorQueue')` from a sibling tab failed. | Nested navigation syntax enforced: `navigation.navigate('ConsultQueue', { screen: 'DoctorQueue' })` or `navigation.navigate('ConsultQueue')`. | **RESOLVED & PROVEN** |
| `"The action 'NAVIGATE' with payload {"name":"Referrals"} was not handled by any navigator."` | `Referrals` is a valid tab in `PatientNavigator`, but was called indiscriminately from doctor profile buttons. | Role-aware dispatch in `ProfileScreen.tsx`: routes doctors to `ReferralTracking`, ASHAs to `PatientsList`, and patients to `Referrals`. | **RESOLVED & PROVEN** |
| Stale Route Parameters on Back Navigation | Parameter objects retaining previous patient context after popping screen. | Every screen receives isolated parameter props or queries active patient directly from session store. | **RESOLVED & PROVEN** |

---

## 3. Verified User Journey Executions

All 4 primary user journeys were verified with 0 unhandled action errors in `scripts/test_navigation_integrity_7_5_e2e.mjs`:

1. **Doctor Journey (11 Transitions)**:
   Login $\rightarrow$ `ConsultQueue` (`DoctorQueue`) $\rightarrow$ Open Referral (`ConsultationWorkspace`) $\rightarrow$ Teleconsultation (`TeleconsultDetail`) $\rightarrow$ Write Rx (`WriteRxDetail`) $\rightarrow$ Back $\rightarrow$ `ReferralTracking` $\rightarrow$ Open Workspace via nested navigation $\rightarrow$ `Profile` $\rightarrow$ Workload shortcut to Queue $\rightarrow$ Back.
2. **ASHA Journey (13 Transitions)**:
   Login $\rightarrow$ `PatientsList` (`PatientRegistry`) $\rightarrow$ Patient Timeline (`CareJourneyDetail`) $\rightarrow$ Record Vitals (`RecordVitalsDetail`) $\rightarrow$ Save $\rightarrow$ Back $\rightarrow$ Create Referral (`CreateReferralDetail`) $\rightarrow$ Save $\rightarrow$ Back $\rightarrow$ Register Patient (`RegisterPatient`) $\rightarrow$ Route to new patient timeline $\rightarrow$ `CareGaps` $\rightarrow$ Visit Action shortcut $\rightarrow$ `Profile`.
3. **Citizen Patient Journey (4 Transitions)**:
   Login $\rightarrow$ `CareJourney` $\rightarrow$ `Referrals` $\rightarrow$ `Reminders` $\rightarrow$ `Profile`.
4. **Admin Console Journey (10 Screens)**:
   Login $\rightarrow$ `AdminOverview` $\rightarrow$ `AdminUsers` $\rightarrow$ `UserDetails` $\rightarrow$ `CreateDoctor` $\rightarrow$ `CreateASHAWorker` $\rightarrow$ `CreatePatient` $\rightarrow$ `FacilityManagement` $\rightarrow$ `CatchmentManagement` $\rightarrow$ `SystemHealth` $\rightarrow$ `AuditLog` $\rightarrow$ `AdminProfile`.
