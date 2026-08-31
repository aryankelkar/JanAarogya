# JAN-AAROGYA DEMO DATA SPECIFICATION (6.3)
## Deterministic Demonstration Dataset Specification

**Purpose**: Provide an end-to-end verifiable clinical dataset for live demonstrations, evaluator walkthroughs, and presentation evidence without contaminating live production databases.

---

## 1. The 11 Core Demonstration Clinical Cases

| # | Demo Case Category | Patient Name | Identifier | Village / Facility | Clinical Presentation & Verified System Behavior |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Normal Primary Care** | Anita Deshmukh (38F) | `JA-RGD-204911` | Khandas / Khandas PHC | Routine seasonal fever; vitals normal; prescribed Paracetamol 500mg; completed. |
| **2** | **Urgent Clinical Case** | Ramesh Shinde (52M) | `JA-RGD-391002` | Kashele / Karjat SDH | Uncontrolled hypertension (BP 165/105 mmHg); routed to SDH; doctor accepts; prescribes Amlodipine 5mg. |
| **3** | **Acute Emergency** | Suresh Jadhav (62M) | `JA-RGD-991204` | Ambivli / Karjat SDH | Severe crushing chest pain; BP 190/125, SpO2 88%; **Rank #1 on Queue**; prompts 108 ambulance call. |
| **4** | **Stalled Referral** | Pooja More (29F) | `JA-RGD-181053` | Shivajinagar / Karjat SDH | Routed 36 hours ago (>24h SLA); triggers `STALLED_REFERRAL` care gap on ASHA dashboard. |
| **5** | **Overdue Follow-up** | Sunita Patil (26F) | `JA-RGD-482019` | Khandas / Khandas PHC | Antenatal care visit due 5 days ago; triggers `MISSED_VISIT` care gap; 1-tap ASHA reminder. |
| **6** | **Diagnostic Awaiting Lab** | Savita More (42F) | `JA-RGD-582103` | Kashele / Karjat SDH | Obstetric Ultrasound ordered; status `SAMPLE_COLLECTED`; lab processing underway. |
| **7** | **Abnormal Lab Result** | Kiran Gaikwad (34F) | `JA-RGD-671290` | Khandas / Karjat SDH | CBC completed: `Hb: 8.4 g/dL [LOW]`; doctor reviews and prescribes 60-day Iron therapy. |
| **8** | **Medicine Out-of-Stock** | Dilip Patil (58M) | `JA-RGD-782194` | Khandas / Khandas PHC | Metformin 500mg out of stock at PHC; system automatically recommends Karjat SDH (In Stock, 240 tabs). |
| **9** | **Assisted Teleconsult** | Laxmi Shinde (45F) | `JA-RGD-881290` | Ambivli / Khandas PHC | Video consult drops due to rural 2G network; gracefully falls back to Voice and Offline Chat draft. |
| **10** | **CDS Care Gap** | Meena Bhil (22F) | `JA-RGD-910245` | Kashele / Khandas PHC | Second trimester IFA supplementation overdue; closed automatically upon recording home IFA distribution. |
| **11** | **Completed Closed-Loop** | Ganesh Pawar (50M) | `JA-RGD-998120` | Khandas / Karjat SDH | Cataract surgery referral completed; doctor notes, discharge advice, and follow-up synced to ASHA tablet. |

---

## 2. Demonstration Dataset Integrity Rules

1. **Explicit Demo Sandbox Isolation**:
   - The demo dataset is seeded exclusively in local SQLite test instances or authenticated test sessions.
2. **Zero Hardcoded Metrics**:
   - In live demonstrations, all dashboard counts, queue tallies, and completion rates are computed directly by running `SELECT COUNT(*)` queries over the seeded database.
3. **Reproducibility**:
   - The entire 11-case suite can be re-seeded deterministically in under 200ms via standard database migration fixtures.
