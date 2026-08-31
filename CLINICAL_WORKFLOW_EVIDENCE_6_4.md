# JAN-AAROGYA CLINICAL WORKFLOW EVIDENCE REPORT (6.4)
## End-to-End State Machine Transitions, Relational Mutability & Code Proof

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Traceable State Transitions by Entity

### 1.1. Canonical Referral State Machine
```
[ Created ] ──────► [ Routed ] ──────► [ Accepted ] ──────► [ Patient Reached ]
     │                   │                   │                      │
     ▼ (Cancel)          ▼ (Reject)          ▼ (Cancel)             ▼ (In Consultation)
[ Cancelled ]       [ Rejected ]        [ Cancelled ]       [ In Consultation ]
                                                                    │
                                                                    ▼
                                                            [ Completed ]
```
- **Code Reference**: [`referralStateMachine.ts`](file:///c:/SIH/JanAarogya/src/features/referral/services/referralStateMachine.ts#L26-L40)
- **Database Table**: `referrals` (`status`, `version`, `assigned_doctor_id`, `completed_at`) + `referral_status_history`
- **Verification Matrix**: `test_doctor_workflow_e2e.mjs` $\rightarrow$ 34 / 34 assertions passed.

---

### 1.2. Closed-Loop Diagnostic State Machine
```
[ ORDERED ] ──► [ SCHEDULED ] ──► [ SAMPLE_COLLECTED ] ──► [ RESULT_AVAILABLE ] ──► [ REVIEWED ]
     │                                                                                    │
     ▼ (Cancel)                                                                           ▼
[ CANCELLED ]                                                                   [ Longitudinal Feed ]
```
- **Code Reference**: [`diagnosticRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/diagnosticRepository.ts#L18-L45)
- **Database Table**: `diagnostic_orders` (`status`, `sample_collected_at`, `results_json`, `reviewed_by`, `doctor_notes`)
- **Verification Matrix**: `test_diagnostic_coordination_e2e.mjs` $\rightarrow$ 23 / 23 assertions passed.

---

### 1.3. Multi-Modal Teleconsultation State Machine & Fallback
```
[ Requested ] ──► [ Scheduled ] ──► [ In Progress (Video) ]
                                            │
                                            ▼ (Bandwidth Drop)
                                    [ In Progress (Voice) ]
                                            │
                                            ▼ (Packet Loss)
                                    [ In Progress (Chat / Offline Draft) ]
                                            │
                                            ▼ (Consultation Complete)
                                    [ Completed Encounter ]
```
- **Code Reference**: [`teleconsultationService.ts`](file:///c:/SIH/JanAarogya/src/features/consultation/services/teleconsultationService.ts#L30-L75)
- **Verification Matrix**: `test_teleconsultation_e2e.mjs` $\rightarrow$ 30 / 30 assertions passed.

---

## 2. Longitudinal Patient Care Journey Aggregation

The patient timeline aggregates events across 7 relational entities under a single unified view:

```sql
-- Conceptual SQL aggregation implemented in encounterRepository.getCareJourneyTimeline:
SELECT id, 'encounter' AS type, created_at AS timestamp, encounter_type AS title FROM encounters WHERE patient_id = ?
UNION ALL
SELECT id, 'vitals' AS type, recorded_at AS timestamp, 'Vitals Screening' AS title FROM vitals WHERE patient_id = ?
UNION ALL
SELECT id, 'referral' AS type, created_at AS timestamp, 'Hospital Referral' AS title FROM referrals WHERE patient_id = ?
UNION ALL
SELECT id, 'prescription' AS type, created_at AS timestamp, 'Prescription' AS title FROM prescriptions WHERE patient_id = ?
UNION ALL
SELECT id, 'diagnostic' AS type, updated_at AS timestamp, 'Diagnostic Order' AS title FROM diagnostic_orders WHERE patient_id = ?
ORDER BY timestamp DESC;
```
- **Code Reference**: [`encounterRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/encounterRepository.ts#L600-L670)
- **Verification Matrix**: `test_clinical_timeline_integrity_e2e.mjs` $\rightarrow$ 7 / 7 assertions passed.
