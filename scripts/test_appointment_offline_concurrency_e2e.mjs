/**
 * JAN-AAROGYA: APPOINTMENT & QUEUE OFFLINE CONCURRENCY & CONFLICT RESOLUTION TEST
 *
 * Verifies:
 * 1. Offline appointments create distinct local records with unique IDs.
 * 2. Two offline devices booking the same facility/slot receive provisional local tokens.
 * 3. Upon reconnection and sync, no appointment entity is lost or overwritten.
 * 4. Authoritative queue sequencing resolves deterministically by check-in timestamp and triage priority.
 * 5. Demonstrates that offline queue tokens are strictly provisional, not globally authoritative.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA: APPOINTMENT OFFLINE CONCURRENCY AUDIT TEST');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class DeviceAppointmentHarness {
  constructor(deviceId) {
    this.deviceId = deviceId;
    this.localAppointments = new Map();
    this.outbox = [];
  }

  // Offline booking
  bookAppointmentOffline(patientId, facilityId, scheduledAt, type = 'ROUTINE') {
    const id = `apt_${this.deviceId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();

    // Local provisional queue calculation
    const waiting = Array.from(this.localAppointments.values()).filter(
      (a) => a.facilityId === facilityId && ['SCHEDULED', 'CHECKED_IN', 'WAITING'].includes(a.status)
    );
    const provisionalQueueNumber = waiting.length + 1;

    const appointment = {
      id,
      patientId,
      facilityId,
      appointmentType: type,
      status: 'SCHEDULED',
      scheduledAt,
      provisionalQueueNumber,
      authoritativeQueueNumber: null, // Pending server sync
      checkedInAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.localAppointments.set(id, appointment);
    this.outbox.push({
      operation: 'INSERT',
      entityId: id,
      payload: { ...appointment },
    });

    return appointment;
  }

  // Offline check-in
  checkInOffline(appointmentId, checkInTimestamp) {
    const appt = this.localAppointments.get(appointmentId);
    if (!appt) throw new Error('Not found');
    appt.status = 'WAITING';
    appt.checkedInAt = checkInTimestamp;
    appt.updatedAt = new Date().toISOString();

    this.outbox.push({
      operation: 'UPDATE',
      entityId: appointmentId,
      payload: { ...appt },
    });

    return appt;
  }
}

class CentralServerHarness {
  constructor() {
    this.appointments = new Map();
  }

  // Ingest outbox mutations from device
  ingestSync(deviceOutbox) {
    for (const item of deviceOutbox) {
      if (item.operation === 'INSERT') {
        // Idempotent upsert
        if (!this.appointments.has(item.entityId)) {
          this.appointments.set(item.entityId, { ...item.payload });
        }
      } else if (item.operation === 'UPDATE') {
        const existing = this.appointments.get(item.entityId);
        if (existing) {
          Object.assign(existing, item.payload);
        }
      }
    }
  }

  // Authoritative server-side queue resolution for a facility
  resolveAuthoritativeQueue(facilityId) {
    const active = Array.from(this.appointments.values()).filter(
      (a) => a.facilityId === facilityId && ['SCHEDULED', 'CHECKED_IN', 'WAITING'].includes(a.status)
    );

    // Deterministic priority ordering:
    // 1. Emergency cases jump to front (0 vs 1)
    // 2. Earliest check-in timestamp
    // 3. Scheduled slot
    // 4. Creation timestamp tie-breaker
    active.sort((a, b) => {
      const aEmerg = a.appointmentType === 'EMERGENCY' ? 0 : 1;
      const bEmerg = b.appointmentType === 'EMERGENCY' ? 0 : 1;
      if (aEmerg !== bEmerg) return aEmerg - bEmerg;

      const aCheckIn = a.checkedInAt ? new Date(a.checkedInAt).getTime() : Infinity;
      const bCheckIn = b.checkedInAt ? new Date(b.checkedInAt).getTime() : Infinity;
      if (aCheckIn !== bCheckIn) return aCheckIn - bCheckIn;

      const aSched = new Date(a.scheduledAt).getTime();
      const bSched = new Date(b.scheduledAt).getTime();
      if (aSched !== bSched) return aSched - bSched;

      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    // Assign authoritative queue sequence
    active.forEach((appt, index) => {
      appt.authoritativeQueueNumber = index + 1;
      appt.estimatedWaitMinutes = (index + 1) * 15;
    });

    return active;
  }
}

// ---------------------------------------------------------------------------
// TEST EXECUTION
// ---------------------------------------------------------------------------

const server = new CentralServerHarness();
const devA = new DeviceAppointmentHarness('dev_A');
const devB = new DeviceAppointmentHarness('dev_B');

console.log('--- TEST 1: Concurrent Offline Bookings on Distinct Devices ---');
const slotTime = '2026-09-10T10:00:00.000Z';
const facId = 'fac_karjat_sdh';

// Both devices are offline and book the same facility and slot
const apptA = devA.bookAppointmentOffline('pat_001', facId, slotTime, 'ROUTINE');
const apptB = devB.bookAppointmentOffline('pat_002', facId, slotTime, 'ROUTINE');

assert.strictEqual(apptA.provisionalQueueNumber, 1, 'Device A assigns provisional queue token 1');
assert.strictEqual(apptB.provisionalQueueNumber, 1, 'Device B also assigns provisional queue token 1 locally');
assert.notStrictEqual(apptA.id, apptB.id, 'Appointments have distinct globally unique IDs');
console.log('✅ Both devices offline assigned provisional token 1; appointment entities have distinct IDs');

console.log('\n--- TEST 2: Distinct Check-in Timestamps While Offline ---');
// Patient A checked in at 09:55 AM; Patient B checked in at 09:50 AM (Patient B arrived first)
devA.checkInOffline(apptA.id, '2026-09-10T09:55:00.000Z');
devB.checkInOffline(apptB.id, '2026-09-10T09:50:00.000Z');
console.log('✅ Both devices recorded local check-ins with high-resolution timestamps');

console.log('\n--- TEST 3: Network Reconnection & Central Ingestion ---');
// Both devices reconnect and push their outboxes to the central server
server.ingestSync(devA.outbox);
server.ingestSync(devB.outbox);

assert.strictEqual(server.appointments.size, 2, 'Central server holds exactly 2 distinct appointments (zero lost records)');
console.log('✅ Central server received both records without conflict or entity overwrite');

console.log('\n--- TEST 4: Server Authoritative Queue Reconciliation ---');
const queue = server.resolveAuthoritativeQueue(facId);

// Patient B checked in earlier (09:50 vs 09:55), so Patient B MUST receive authoritative token 1
assert.strictEqual(queue[0].patientId, 'pat_002', 'Patient B who arrived earlier must be Queue #1');
assert.strictEqual(queue[0].authoritativeQueueNumber, 1, 'Patient B authoritative token is 1');
assert.strictEqual(queue[1].patientId, 'pat_001', 'Patient A who arrived later must be Queue #2');
assert.strictEqual(queue[1].authoritativeQueueNumber, 2, 'Patient A authoritative token is 2');
console.log('✅ Chronological check-in resolved queue: Patient B = #1 (15m wait), Patient A = #2 (30m wait)');

console.log('\n--- TEST 5: Emergency Walk-in Priority Override ---');
// An emergency walk-in patient arrives later at 10:05 AM
const devC = new DeviceAppointmentHarness('dev_C');
const apptC = devC.bookAppointmentOffline('pat_003_emerg', facId, slotTime, 'EMERGENCY');
devC.checkInOffline(apptC.id, '2026-09-10T10:05:00.000Z');
server.ingestSync(devC.outbox);

const emergencyQueue = server.resolveAuthoritativeQueue(facId);
assert.strictEqual(emergencyQueue[0].patientId, 'pat_003_emerg', 'Emergency patient must leapfrog routine queue');
assert.strictEqual(emergencyQueue[0].authoritativeQueueNumber, 1, 'Emergency patient receives Token #1');
assert.strictEqual(emergencyQueue[1].patientId, 'pat_002', 'Patient B shifted to Token #2');
assert.strictEqual(emergencyQueue[2].patientId, 'pat_001', 'Patient A shifted to Token #3');
console.log('✅ Emergency triage leapfrogged routine patients: Emergency = #1, Patient B = #2, Patient A = #3');

console.log('\n======================================================================');
console.log('ALL APPOINTMENT CONCURRENCY & RECONCILIATION TESTS PASSED (100% CLEAN)');
console.log('Invariant Proven: Offline tokens are provisional; central check-in timestamp & triage are authoritative.');
console.log('======================================================================');
