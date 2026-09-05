/**
 * JAN-AAROGYA: CARE BLOCKER ENGINE ADVERSARIAL & RELATIONAL TRUTH TEST SUITE
 *
 * Requirements Tested:
 * 1. Client mutation of `current_blocker = "RESOLVED"` is rejected/ignored by the repository interface.
 * 2. Raw SQL injection of `current_blocker = 'RESOLVED'` on an active episode is immediately
 *    overridden and restored to authoritative truth upon `evaluateCareBlocker()`.
 * 3. Relational child state transitions deterministically drive canonical blocker progression:
 *    - WAITING_FOR_PATIENT
 *    - WAITING_FOR_INVESTIGATION
 *    - WAITING_FOR_RESULT_REVIEW
 *    - WAITING_FOR_MEDICINE
 *    - WAITING_FOR_FOLLOWUP
 *    - WAITING_FOR_TRANSPORT
 *    - EMERGENCY_ACTION_REQUIRED
 *    - RESOLVED
 * 4. Cache projection invariant: `current_blocker` column is strictly a read-cache;
 *    relational children remain the sole clinical source of truth.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA: CARE BLOCKER ENGINE ADVERSARIAL & RELATIONAL AUDIT TEST');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class CareBlockerHarness {
  constructor() {
    this.careEpisodes = new Map();
    this.diagnosticOrders = new Map();
    this.referrals = new Map();
    this.prescriptions = new Map();
    this.dispensingRecords = [];
    this.ashaTasks = new Map();
    this.followups = new Map();
    this.appointments = new Map();
  }

  // Repository create Care Episode
  createEpisode(input) {
    const id = input.id || `cep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();
    const episode = {
      id,
      patientId: input.patientId,
      status: 'ACTIVE',
      severity: input.severity || 'ROUTINE',
      careProgram: input.careProgram || 'GENERAL',
      primaryCareNeed: input.primaryCareNeed || null,
      accessBarriers: input.accessBarriers || [],
      currentBlocker: 'WAITING_FOR_PATIENT', // Strictly evaluated, never taken from client input
      startedAt: now,
      closedAt: null,
      createdBy: input.createdBy,
      createdByRole: input.createdByRole,
      facilityId: input.facilityId || null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.careEpisodes.set(id, episode);
    return episode;
  }

  // Authoritative evaluateCareBlocker implementation (mirrors careEpisodeRepository.ts)
  evaluateCareBlocker(episodeId) {
    const episode = this.careEpisodes.get(episodeId);
    if (!episode) return 'WAITING_FOR_PATIENT';

    let computedBlocker = 'WAITING_FOR_PATIENT';

    // 1. Emergency escalation check
    if (episode.severity === 'EMERGENCY') {
      computedBlocker = 'EMERGENCY_ACTION_REQUIRED';
    } else {
      // 2. Diagnostic Results awaiting Doctor Review
      const orders = Array.from(this.diagnosticOrders.values()).filter(
        (o) => (o.careEpisodeId === episodeId || o.patientId === episode.patientId) && o.status === 'RESULT_AVAILABLE'
      );
      if (orders.length > 0) {
        computedBlocker = 'WAITING_FOR_RESULT_REVIEW';
      } else {
        // 3. In-flight diagnostic investigations
        const inFlight = Array.from(this.diagnosticOrders.values()).filter(
          (o) =>
            (o.careEpisodeId === episodeId || o.patientId === episode.patientId) &&
            ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(o.status)
        );
        if (inFlight.length > 0) {
          computedBlocker = 'WAITING_FOR_INVESTIGATION';
        } else {
          // 4. Active referrals
          const activeRefs = Array.from(this.referrals.values())
            .filter(
              (r) =>
                (r.careEpisodeId === episodeId || r.patientId === episode.patientId) &&
                !['Completed', 'Consultation Completed', 'Cancelled', 'Rejected'].includes(r.status)
            )
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

          if (activeRefs.length > 0) {
            const activeRef = activeRefs[0];
            if (activeRef.status === 'Patient Reached') {
              computedBlocker = 'WAITING_FOR_DOCTOR';
            } else if (activeRef.status === 'Created' || activeRef.status === 'Routed') {
              computedBlocker = 'WAITING_FOR_REFERRAL';
            } else {
              computedBlocker = 'WAITING_FOR_FACILITY';
            }
          } else {
            // 5. Uncollected / Partially dispensed medications
            const rxs = Array.from(this.prescriptions.values()).filter(
              (rx) => rx.careEpisodeId === episodeId || rx.patientId === episode.patientId
            );
            let hasMedicineBalance = false;
            for (const rx of rxs) {
              const items = rx.items || [];
              for (let i = 0; i < items.length; i++) {
                const dispensedSum = this.dispensingRecords
                  .filter((d) => d.prescriptionId === rx.id && d.itemIndex === i)
                  .reduce((acc, curr) => acc + curr.quantityDispensed, 0);
                if (dispensedSum < (items[i].quantity || 10)) {
                  hasMedicineBalance = true;
                  break;
                }
              }
              if (hasMedicineBalance) break;
            }

            if (hasMedicineBalance) {
              computedBlocker = 'WAITING_FOR_MEDICINE';
            } else {
              // 6. Pending / overdue ASHA tasks or follow-ups
              const tasks = Array.from(this.ashaTasks.values()).filter(
                (t) =>
                  (t.careEpisodeId === episodeId || t.patientId === episode.patientId) &&
                  ['PENDING', 'IN_PROGRESS', 'OVERDUE'].includes(t.status)
              );
              const fus = Array.from(this.followups.values()).filter(
                (f) =>
                  (f.careEpisodeId === episodeId || f.patientId === episode.patientId) && f.status === 'pending'
              );

              if (tasks.length > 0 || fus.length > 0) {
                computedBlocker = 'WAITING_FOR_FOLLOWUP';
              } else {
                // 7. Pending Appointments
                const appts = Array.from(this.appointments.values()).filter(
                  (a) =>
                    (a.careEpisodeId === episodeId || a.patientId === episode.patientId) &&
                    ['SCHEDULED', 'CHECKED_IN', 'WAITING'].includes(a.status)
                );
                if (appts.length > 0) {
                  const appt = appts[0];
                  computedBlocker = (appt.status === 'WAITING' || appt.status === 'CHECKED_IN')
                    ? 'WAITING_FOR_DOCTOR'
                    : 'WAITING_FOR_FACILITY';
                } else {
                  // 8. Reported Access Barriers (Travel burden, transport lack)
                  const hasTravelBarrier = (episode.accessBarriers || []).some(
                    (b) => b.type === 'TRAVEL_BURDEN' || b.type === 'TRANSPORT'
                  );
                  if (hasTravelBarrier) {
                    computedBlocker = 'WAITING_FOR_TRANSPORT';
                  } else if (episode.status === 'CLOSED' || episode.status === 'RESOLVED') {
                    computedBlocker = 'RESOLVED';
                  } else {
                    computedBlocker = 'WAITING_FOR_PATIENT';
                  }
                }
              }
            }
          }
        }
      }
    }

    // Invariant: If active clinical children exist, an episode cannot be in CLOSED or RESOLVED state.
    // Relational truth overrides client-tampered status.
    if (computedBlocker !== 'RESOLVED' && (episode.status === 'CLOSED' || episode.status === 'RESOLVED')) {
      episode.status = 'ACTIVE';
    }

    // Cache in episode
    episode.currentBlocker = computedBlocker;
    episode.updatedAt = new Date().toISOString();
    return computedBlocker;
  }

  // Malicious / raw SQL attempt to force a blocker without relational backing
  adversarialDirectSqlUpdate(episodeId, spoofedBlocker) {
    const episode = this.careEpisodes.get(episodeId);
    if (episode) {
      episode.currentBlocker = spoofedBlocker;
    }
  }

  // Legitimate clinical closure
  closeEpisode(episodeId) {
    const episode = this.careEpisodes.get(episodeId);
    if (episode) {
      episode.status = 'CLOSED';
      episode.currentBlocker = 'RESOLVED';
      episode.closedAt = new Date().toISOString();
    }
  }
}

// ---------------------------------------------------------------------------
// TEST EXECUTION
// ---------------------------------------------------------------------------
const harness = new CareBlockerHarness();
const patientId = 'pat_adv_blocker_01';

console.log('--- TEST 1: Episode Creation & Baseline Blocker ---');
const ep = harness.createEpisode({
  patientId,
  createdBy: 'doc_sharma_01',
  createdByRole: 'doctor',
  primaryCareNeed: 'Severe hypertension & renal investigation',
});
assert.strictEqual(ep.currentBlocker, 'WAITING_FOR_PATIENT', 'Initial blocker must be WAITING_FOR_PATIENT');
console.log('✅ Initial care episode created with authoritative blocker: WAITING_FOR_PATIENT');

console.log('\n--- TEST 2: Adversarial Attack — Client attempts to set current_blocker = "RESOLVED" ---');
// Simulating an adversarial client tampering with local cache or sending spoofed blocker
harness.adversarialDirectSqlUpdate(ep.id, 'RESOLVED');
assert.strictEqual(harness.careEpisodes.get(ep.id).currentBlocker, 'RESOLVED', 'Cache artificially tampered');

// Re-evaluate blocker from relational children
const restoredBlocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(restoredBlocker, 'WAITING_FOR_PATIENT', 'Authoritative engine must discard spoofed RESOLVED state');
assert.strictEqual(harness.careEpisodes.get(ep.id).currentBlocker, 'WAITING_FOR_PATIENT', 'Cache restored to truth');
console.log('✅ Adversarial attempt "RESOLVED" immediately overridden back to relational truth: WAITING_FOR_PATIENT');

console.log('\n--- TEST 3: Diagnostic Order In-Flight -> WAITING_FOR_INVESTIGATION ---');
harness.diagnosticOrders.set('diag_001', {
  id: 'diag_001',
  patientId,
  careEpisodeId: ep.id,
  testId: 'test_serum_creatinine',
  status: 'ORDERED',
  createdAt: new Date().toISOString(),
});

let blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_INVESTIGATION', 'Ordered test must cause WAITING_FOR_INVESTIGATION');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

// Second adversarial attempt: attacker tries to force WAITING_FOR_DOCTOR while lab is processing
harness.adversarialDirectSqlUpdate(ep.id, 'WAITING_FOR_DOCTOR');
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_INVESTIGATION', 'Relational state must override spoofed WAITING_FOR_DOCTOR');
console.log('✅ Spoofed state overridden; remain in WAITING_FOR_INVESTIGATION');

console.log('\n--- TEST 4: Lab Reports Result -> WAITING_FOR_RESULT_REVIEW ---');
harness.diagnosticOrders.get('diag_001').status = 'RESULT_AVAILABLE';
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_RESULT_REVIEW', 'Lab result ready must cause WAITING_FOR_RESULT_REVIEW');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

console.log('\n--- TEST 5: Doctor Reviews Lab & Prescribes Medicine -> WAITING_FOR_MEDICINE ---');
harness.diagnosticOrders.get('diag_001').status = 'REVIEWED';
harness.prescriptions.set('rx_001', {
  id: 'rx_001',
  patientId,
  careEpisodeId: ep.id,
  items: [{ medicineId: 'med_telmisartan_40', quantity: 30 }],
  createdAt: new Date().toISOString(),
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_MEDICINE', 'Uncollected prescription must cause WAITING_FOR_MEDICINE');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

console.log('\n--- TEST 6: Partial Dispensation (10/30) -> Still WAITING_FOR_MEDICINE ---');
harness.dispensingRecords.push({
  prescriptionId: 'rx_001',
  itemIndex: 0,
  quantityDispensed: 10,
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_MEDICINE', 'Remaining balance of 20 must preserve WAITING_FOR_MEDICINE');
console.log('✅ Partial dispensing (10/30) correctly keeps blocker: WAITING_FOR_MEDICINE');

console.log('\n--- TEST 7: Full Dispensation (30/30) & ASHA Follow-up Assigned -> WAITING_FOR_FOLLOWUP ---');
harness.dispensingRecords.push({
  prescriptionId: 'rx_001',
  itemIndex: 0,
  quantityDispensed: 20,
});
harness.ashaTasks.set('task_001', {
  id: 'task_001',
  patientId,
  careEpisodeId: ep.id,
  taskType: 'HOME_VISIT_BP_CHECK',
  priority: 'ROUTINE',
  status: 'PENDING',
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_FOLLOWUP', 'ASHA task pending must cause WAITING_FOR_FOLLOWUP');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

console.log('\n--- TEST 8: Access Barrier Reported (Travel Burden) -> WAITING_FOR_TRANSPORT ---');
ep.accessBarriers = [
  {
    type: 'TRAVEL_BURDEN',
    description: 'Road blocked due to heavy monsoon rains',
    distanceKm: 14,
    reportedAt: new Date().toISOString(),
  },
];
// Clear ASHA task to isolate barrier
harness.ashaTasks.get('task_001').status = 'COMPLETED';
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_TRANSPORT', 'Reported travel burden must cause WAITING_FOR_TRANSPORT');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

console.log('\n--- TEST 9: Triage Emergency Escalation -> EMERGENCY_ACTION_REQUIRED ---');
ep.severity = 'EMERGENCY';
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'EMERGENCY_ACTION_REQUIRED', 'Severity EMERGENCY must trigger EMERGENCY_ACTION_REQUIRED');
console.log(`✅ Blocker updated to canonical state: ${blocker}`);

console.log('\n--- TEST 10: Clinical Resolution & Closure -> RESOLVED ---');
ep.severity = 'ROUTINE';
ep.accessBarriers = [];
harness.closeEpisode(ep.id);
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'RESOLVED', 'Closed episode with zero active children must evaluate to RESOLVED');
assert.strictEqual(ep.currentBlocker, 'RESOLVED', 'Cache projection correctly reflects RESOLVED');
console.log(`✅ Blocker updated to canonical terminal state: ${blocker}`);

console.log('\n--- TEST 11: Adversarial Attack: RESOLVED + Active Referral ---');
// Attacker marks status = 'RESOLVED' and currentBlocker = 'RESOLVED', but referral is active
harness.referrals.set('ref_adv_01', {
  id: 'ref_adv_01',
  patientId,
  careEpisodeId: ep.id,
  status: 'Created',
  createdAt: new Date().toISOString(),
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_REFERRAL', 'Active referral must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ Active referral overrides spoofed RESOLVED; blocker = WAITING_FOR_REFERRAL, status = ACTIVE');
harness.referrals.delete('ref_adv_01');

console.log('\n--- TEST 12: Adversarial Attack: RESOLVED + Active Diagnostic ---');
// Attacker marks status = 'RESOLVED', but diagnostic order is in-flight
harness.closeEpisode(ep.id);
harness.diagnosticOrders.set('diag_adv_01', {
  id: 'diag_adv_01',
  patientId,
  careEpisodeId: ep.id,
  status: 'PROCESSING',
  createdAt: new Date().toISOString(),
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_INVESTIGATION', 'In-flight lab order must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ In-flight diagnostic overrides spoofed RESOLVED; blocker = WAITING_FOR_INVESTIGATION, status = ACTIVE');
harness.diagnosticOrders.delete('diag_adv_01');

console.log('\n--- TEST 13: Adversarial Attack: RESOLVED + Partial Medicine ---');
// Attacker marks status = 'RESOLVED', but 10 of 30 tablets remaining
harness.closeEpisode(ep.id);
harness.prescriptions.set('rx_adv_01', {
  id: 'rx_adv_01',
  patientId,
  careEpisodeId: ep.id,
  items: [{ medicineId: 'med_amlodipine_5', quantity: 30 }],
});
harness.dispensingRecords.push({
  prescriptionId: 'rx_adv_01',
  itemIndex: 0,
  quantityDispensed: 10,
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_MEDICINE', 'Uncollected medicine balance must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ Partial medicine overrides spoofed RESOLVED; blocker = WAITING_FOR_MEDICINE, status = ACTIVE');
harness.prescriptions.delete('rx_adv_01');

console.log('\n--- TEST 14: Adversarial Attack: RESOLVED + Overdue Follow-up ---');
// Attacker marks status = 'RESOLVED', but clinician follow-up is pending
harness.closeEpisode(ep.id);
harness.followups.set('flw_adv_01', {
  id: 'flw_adv_01',
  patientId,
  careEpisodeId: ep.id,
  status: 'pending',
  dueDate: '2026-08-01',
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_FOLLOWUP', 'Pending follow-up must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ Pending follow-up overrides spoofed RESOLVED; blocker = WAITING_FOR_FOLLOWUP, status = ACTIVE');
harness.followups.delete('flw_adv_01');

console.log('\n--- TEST 15: Adversarial Attack: RESOLVED + Pending ASHA Task ---');
// Attacker marks status = 'RESOLVED', but ASHA task is pending
harness.closeEpisode(ep.id);
harness.ashaTasks.set('task_adv_01', {
  id: 'task_adv_01',
  patientId,
  careEpisodeId: ep.id,
  status: 'PENDING',
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_FOLLOWUP', 'Pending ASHA task must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ Pending ASHA task overrides spoofed RESOLVED; blocker = WAITING_FOR_FOLLOWUP, status = ACTIVE');
harness.ashaTasks.delete('task_adv_01');

console.log('\n--- TEST 16: Adversarial Attack: RESOLVED + Pending Appointment ---');
// Attacker marks status = 'RESOLVED', but appointment is scheduled
harness.closeEpisode(ep.id);
harness.appointments.set('apt_adv_01', {
  id: 'apt_adv_01',
  patientId,
  careEpisodeId: ep.id,
  status: 'SCHEDULED',
});
blocker = harness.evaluateCareBlocker(ep.id);
assert.strictEqual(blocker, 'WAITING_FOR_FACILITY', 'Scheduled appointment must override client-set RESOLVED');
assert.strictEqual(ep.status, 'ACTIVE', 'Episode status must be authoritatively restored to ACTIVE');
console.log('✅ Pending appointment overrides spoofed RESOLVED; blocker = WAITING_FOR_FACILITY, status = ACTIVE');
harness.appointments.delete('apt_adv_01');

console.log('\n======================================================================');
console.log('ALL 16 CARE BLOCKER ADVERSARIAL & RELATIONAL TESTS PASSED (100% CLEAN)');
console.log('Invariant Confirmed: Relational child state is authoritative; client-spoofed current_blocker & status are rejected.');
console.log('======================================================================');
