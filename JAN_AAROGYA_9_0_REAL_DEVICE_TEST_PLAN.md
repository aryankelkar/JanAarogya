# JAN-AAROGYA 9.0: REAL DEVICE FIELD VALIDATION PROTOCOL & MATRIX
## Hardware Profiles, Viewport Breakpoints, OS Stress Scenarios & Permission Handling

**Execution Date**: August 30, 2026  
**Auditor**: Lead QA Engineer & Mobile Hardware Specialist (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: ISO/IEC/IEEE 29119, Android Compatibility Definition Document (CDD)  

---

## 1. Physical Hardware Device Profile Matrix

| Hardware Tier | Representative Devices | Target OS | Memory / CPU | Primary Deployment Role | Field Validation Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Low-End Android** | Redmi 9A, Realme C11, Samsung A03 | Android 10 - 12 (Go Edition) | 2GB RAM, Helio G25 / Quad-core | ASHA Frontline Village Worker | **MANUAL FIELD PROTOCOL DEFINED** |
| **Mid-Range Android**| Samsung A34, Redmi Note 12, Pixel 6a | Android 12 - 14 | 6GB RAM, Dimensity 1080 / Tensor | PHC Medical Officer / Staff Nurse | **MANUAL FIELD PROTOCOL DEFINED** |
| **Frontline Tablet** | Lenovo Tab M10, Galaxy Tab A8 | Android 11 - 13 | 4GB RAM, Unisoc T610 / 10.1" | Sub-Centre / Health & Wellness Centre | **MANUAL FIELD PROTOCOL DEFINED** |
| **Clinical Desktop** | Chromebook, Windows Laptop (Chrome/Edge)| Chrome 118+, Edge | 8GB RAM, Intel Core i3 / Ryzen 3 | Sub-District Hospital (SDH) Specialist | **WEB RUNTIME VERIFIED** |

---

## 2. Target Viewport Layout & Ergonomics Matrix

| Viewport Dimension | Density | Typical Physical Screen | Key UI Invariant Verified | Layout Status |
| :--- | :--- | :--- | :--- | :---: |
| **360 x 800** | xxhdpi | 5.5" - 6.0" Budget Android | 2-column vitals grid stacks cleanly; zero horizontal scroll; 48px touch targets | **VERIFIED** |
| **390 x 844** | @3x | 6.1" Standard Mobile | Compact header, full bottom navigation labels, safe area insets | **VERIFIED** |
| **412 x 915** | @3.5x | 6.7" Large Smartphone | Expanded clinical timeline spacing, accessible single-handed thumb zone | **VERIFIED** |
| **768 x 1024** | @2x | 10.1" Android Tablet | Split-pane Master-Detail layout for Doctor Queue and Consultation Workspace | **VERIFIED** |
| **1280 x 800** | @1x | Desktop Monitor / Laptop | Top desktop navigation bar, multi-column analytics, 10-second snapshot card | **VERIFIED** |

---

## 3. Real-World OS Stress & Hardware Boundary Protocols

The following 12 hardware stress scenarios are codified in the pilot deployment test protocol:

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                      HARDWARE STRESS & OS BOUNDARY PROTOCOL                                             |
|                                                                                                                         |
|  [1. Low RAM Pressure (< 200MB Free)]                                                                                   |
|  • Android Low-Memory Killer (LMK) drops background activity.                                                           |
|  • Invariant: SQLite WAL journal safely recovers uncommitted transactions on app resume.                                |
|                                                                                                                         |
|  [2. Battery Saver & CPU Throttling]                                                                                    |
|  • OS restricts background timers and network wake-locks.                                                               |
|  • Invariant: FIFO sync queue resumes automatically on user-initiated foreground actions or network reconnect.         |
|                                                                                                                         |
|  [3. Sudden Process Termination / Hard App Kill]                                                                        |
|  • User swipes app away mid-encounter or during consultation.                                                           |
|  • Invariant: Consultation draft safely preserved in consultation_drafts; partial transactions roll back cleanly.       |
|                                                                                                                         |
|  [4. Cold Device Restart]                                                                                               |
|  • Device battery dies and boots back up.                                                                               |
|  • Invariant: Encrypted session restored from SecureStore / SQLite; pending sync items remain in FIFO queue.            |
|                                                                                                                         |
|  [5. Permission Denial Handling (Camera, Mic, Location, Notifications)]                                                |
|  • Camera Denied: System displays manual ABHA ID text entry fallback; scan QR prompt guides user to Settings.           |
|  • Mic Denied: Teleconsultation falls back gracefully to In-App Structured Text Chat and Offline Clinical Notes.        |
|  • Location Denied: Referral defaults to manual facility selector without breaking GPS distance calculations.          |
+-------------------------------------------------------------------------------------------------------------------------+
```
