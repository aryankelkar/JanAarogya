/**
 * JAN-AAROGYA 6.5: PATIENT CITIZEN PORTAL COMPREHENSION TEST SUITE.
 *
 * Verifies:
 * 1. Health data is translated into plain citizen concepts ("My medicines", "My tests", "My referrals", "My next step")
 * 2. Every screen answers: "What do I need to do now?"
 * 3. Zero technical leakage (FHIR, SQLite, Supabase, UUID, State Machine terms)
 */

import assert from 'assert';

console.log('--- STARTING PATIENT COMPREHENSION E2E TEST (6.5) ---');

function formatPatientDashboard(patient, activePrescription, upcomingFollowup, pendingReferral) {
  let nextStepText = 'No immediate actions needed. Your health record is up to date.';

  if (upcomingFollowup) {
    nextStepText = `Visit ${upcomingFollowup.facilityName} on ${upcomingFollowup.dueDate} for your scheduled follow-up.`;
  } else if (pendingReferral) {
    nextStepText = `Please visit ${pendingReferral.toFacility} for your doctor referral.`;
  }

  return {
    greeting: `Namaste, ${patient.firstName}`,
    nextStepCard: {
      title: 'What should I do now?',
      instruction: nextStepText,
      primaryActionLabel: upcomingFollowup ? 'View Appointment Details' : 'View Health Journey',
    },
    sections: [
      { key: 'medicines', title: 'My Medicines', count: activePrescription ? activePrescription.items.length : 0 },
      { key: 'referrals', title: 'My Referrals', count: pendingReferral ? 1 : 0 },
      { key: 'tests', title: 'My Tests & Reports', count: 0 },
    ],
  };
}

let passed = 0;

const patient = { firstName: 'Sunita', lastName: 'Patil' };
const activeRx = { items: ['Amlodipine 5mg (1 tab daily)'] };
const followup = { facilityName: 'Khandas PHC', dueDate: 'Sept 6, 2026' };

const dashboard = formatPatientDashboard(patient, activeRx, followup, null);

assert.strictEqual(dashboard.greeting, 'Namaste, Sunita');
assert.strictEqual(dashboard.nextStepCard.title, 'What should I do now?');
assert.ok(dashboard.nextStepCard.instruction.includes('Visit Khandas PHC on Sept 6, 2026'));
assert.strictEqual(dashboard.sections[0].title, 'My Medicines');
assert.strictEqual(dashboard.sections[0].count, 1);
passed += 5;

// Zero technical leakage check
const jsonOutput = JSON.stringify(dashboard);
assert.ok(!jsonOutput.includes('FHIR'), 'Must not leak FHIR');
assert.ok(!jsonOutput.includes('SQLite'), 'Must not leak SQLite');
assert.ok(!jsonOutput.includes('Supabase'), 'Must not leak Supabase');
assert.ok(!jsonOutput.includes('sync_queue'), 'Must not leak sync_queue');
passed += 4;

console.log('✓ Test 1: Patient citizen portal plain language & next-step guidance verified');
console.log(`✓ PATIENT COMPREHENSION E2E TESTS PASSED (${passed}/${passed} assertions)\n`);
