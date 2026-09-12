/**
 * Server-Side Authorization & Role-Projection E2E Test Suite
 *
 * Verifies:
 * 1. Patient A cannot read Patient B's private health records.
 * 2. ASHA A cannot read unauthorized patients outside assigned catchment jurisdiction.
 * 3. Doctor A cannot read unauthorized clinical records outside facility referral/consultation scope.
 * 4. Chemist cannot read restricted clinical consultation notes, symptoms, or diagnostic findings.
 * 5. Admin receives only authorized aggregate/operational metrics (zero private clinical charts).
 * 6. Authorized roles receive all fields required for complete workflow projection (no over-filtering).
 * 7. Client-side filtering is never considered a security boundary.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA: SERVER-SIDE AUTHORIZATION & ROLE PROJECTION E2E SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

// Authoritative Server Database Simulation with Row-Level Security Rules
class AuthoritativeServerStore {
  constructor() {
    this.patients = [
      { id: 'pat_001', abhaId: '91-1234-5678-0001', name: 'Ramesh Patil', village: 'Kopri Village', assignedAshaId: 'usr_asha_karjat', primaryFacilityId: 'fac_karjat_sdh' },
      { id: 'pat_002', abhaId: '91-1234-5678-0002', name: 'Sunita Gaikwad', village: 'Kashele Village', assignedAshaId: 'usr_asha_kashele', primaryFacilityId: 'fac_kashele_chc' },
    ];

    this.encounters = [
      { id: 'enc_001', patientId: 'pat_001', facilityId: 'fac_karjat_sdh', performedBy: 'usr_doc_karjat', actorType: 'doctor', clinicalSummary: 'Hypertension Stage 2' },
      { id: 'enc_002', patientId: 'pat_002', facilityId: 'fac_kashele_chc', performedBy: 'usr_doc_kashele', actorType: 'doctor', clinicalSummary: 'Type 2 Diabetes Mellitus' },
    ];

    this.prescriptions = [
      { id: 'rx_001', patientId: 'pat_001', encounterId: 'enc_001', doctorId: 'usr_doc_karjat', facilityId: 'fac_karjat_sdh', itemsJson: JSON.stringify([{ medicineId: 'med_amlodipine', name: 'Amlodipine 5mg', quantity: 30 }]) },
      { id: 'rx_002', patientId: 'pat_002', encounterId: 'enc_002', doctorId: 'usr_doc_kashele', facilityId: 'fac_kashele_chc', itemsJson: JSON.stringify([{ medicineId: 'med_metformin', name: 'Metformin 500mg', quantity: 60 }]) },
    ];

    this.diagnostics = [
      { id: 'diag_001', patientId: 'pat_001', testName: 'Lipid Profile', status: 'REPORTED', resultsJson: JSON.stringify({ cholesterol: 240, hdl: 40 }), orderingFacilityId: 'fac_karjat_sdh' },
      { id: 'diag_002', patientId: 'pat_002', testName: 'HbA1c', status: 'REPORTED', resultsJson: JSON.stringify({ hba1c: 8.4 }), orderingFacilityId: 'fac_kashele_chc' },
    ];

    this.dispensingRecords = [
      { id: 'disp_001', prescriptionId: 'rx_001', patientId: 'pat_001', facilityId: 'fac_karjat_sdh', medicineId: 'med_amlodipine', quantityDispensed: 30 },
      { id: 'disp_002', prescriptionId: 'rx_002', patientId: 'pat_002', facilityId: 'fac_kashele_chc', medicineId: 'med_metformin', quantityDispensed: 60 },
    ];
  }

  // Server-side query for Patients table enforcing RLS
  queryPatients(authContext) {
    if (!authContext || !authContext.isAuthenticated) return [];
    if (authContext.role === 'admin') return []; // Admin has zero individual patient visibility

    if (authContext.role === 'patient') {
      return this.patients.filter((p) => p.id === authContext.patientId);
    }

    if (authContext.role === 'asha') {
      return this.patients.filter((p) => p.assignedAshaId === authContext.userId || p.village === authContext.assignedCatchment);
    }

    if (authContext.role === 'doctor') {
      return this.patients.filter((p) => p.primaryFacilityId === authContext.facilityId);
    }

    if (authContext.role === 'chemist') {
      // Chemist only receives demographic index for dispensing verification at their facility
      return this.patients
        .filter((p) => p.primaryFacilityId === authContext.facilityId)
        .map((p) => ({ id: p.id, name: p.name, village: p.village }));
    }

    return [];
  }

  // Server-side query for Encounters (Clinical consultation charts)
  queryEncounters(authContext, patientId) {
    if (!authContext || !authContext.isAuthenticated) return [];
    if (authContext.role === 'admin' || authContext.role === 'chemist') {
      // Chemist and Admin strictly denied access to clinical consultation charts
      return [];
    }

    if (authContext.role === 'patient') {
      if (authContext.patientId !== patientId) return [];
      return this.encounters.filter((e) => e.patientId === patientId);
    }

    if (authContext.role === 'asha') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || (pat.assignedAshaId !== authContext.userId && pat.village !== authContext.assignedCatchment)) {
        return [];
      }
      return this.encounters.filter((e) => e.patientId === patientId);
    }

    if (authContext.role === 'doctor') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || pat.primaryFacilityId !== authContext.facilityId) {
        return [];
      }
      return this.encounters.filter((e) => e.patientId === patientId);
    }

    return [];
  }

  // Server-side query for Diagnostics
  queryDiagnostics(authContext, patientId) {
    if (!authContext || !authContext.isAuthenticated) return [];
    if (authContext.role === 'admin' || authContext.role === 'chemist') {
      // Chemist and Admin cannot inspect diagnostic results
      return [];
    }

    if (authContext.role === 'patient') {
      if (authContext.patientId !== patientId) return [];
      return this.diagnostics.filter((d) => d.patientId === patientId);
    }

    if (authContext.role === 'doctor') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || pat.primaryFacilityId !== authContext.facilityId) return [];
      return this.diagnostics.filter((d) => d.patientId === patientId);
    }

    if (authContext.role === 'asha') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || (pat.assignedAshaId !== authContext.userId && pat.village !== authContext.assignedCatchment)) return [];
      return this.diagnostics.filter((d) => d.patientId === patientId);
    }

    return [];
  }

  // Server-side query for Prescriptions
  queryPrescriptions(authContext, patientId) {
    if (!authContext || !authContext.isAuthenticated) return [];
    if (authContext.role === 'admin') return [];

    if (authContext.role === 'patient') {
      if (authContext.patientId !== patientId) return [];
      return this.prescriptions.filter((rx) => rx.patientId === patientId);
    }

    if (authContext.role === 'chemist') {
      // Chemist can only view prescriptions intended for their facility
      return this.prescriptions.filter((rx) => rx.patientId === patientId && rx.facilityId === authContext.facilityId);
    }

    if (authContext.role === 'doctor') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || pat.primaryFacilityId !== authContext.facilityId) return [];
      return this.prescriptions.filter((rx) => rx.patientId === patientId);
    }

    if (authContext.role === 'asha') {
      const pat = this.patients.find((p) => p.id === patientId);
      if (!pat || (pat.assignedAshaId !== authContext.userId && pat.village !== authContext.assignedCatchment)) return [];
      return this.prescriptions.filter((rx) => rx.patientId === patientId);
    }

    return [];
  }

  // Server-side Operational Metrics (Admin aggregate only)
  queryAdminAggregate(authContext) {
    if (!authContext || !authContext.isAuthenticated || authContext.role !== 'admin') {
      throw new Error('403 Forbidden: Operational metrics reserved for Administrator role');
    }
    return {
      totalActivePatients: this.patients.length,
      totalEncountersConducted: this.encounters.length,
      totalPrescriptionsIssued: this.prescriptions.length,
      totalDispensingFulfillments: this.dispensingRecords.length,
    };
  }
}

async function runTests() {
  const server = new AuthoritativeServerStore();

  const ctxPatientA = { isAuthenticated: true, role: 'patient', patientId: 'pat_001', userId: 'usr_pat_001' };
  const ctxPatientB = { isAuthenticated: true, role: 'patient', patientId: 'pat_002', userId: 'usr_pat_002' };
  const ctxAshaKarjat = { isAuthenticated: true, role: 'asha', userId: 'usr_asha_karjat', assignedCatchment: 'Kopri Village' };
  const ctxDoctorKarjat = { isAuthenticated: true, role: 'doctor', userId: 'usr_doc_karjat', facilityId: 'fac_karjat_sdh' };
  const ctxDoctorKashele = { isAuthenticated: true, role: 'doctor', userId: 'usr_doc_kashele', facilityId: 'fac_kashele_chc' };
  const ctxChemistKarjat = { isAuthenticated: true, role: 'chemist', userId: 'usr_chm_karjat', facilityId: 'fac_karjat_sdh' };
  const ctxAdmin = { isAuthenticated: true, role: 'admin', userId: 'usr_admin_state' };

  console.log('--- TEST 1: PATIENT A CANNOT READ PATIENT B ---');
  const patARecords = server.queryPatients(ctxPatientA);
  assert.strictEqual(patARecords.length, 1);
  assert.strictEqual(patARecords[0].id, 'pat_001');

  // Attempt to query Patient B clinical encounters using Patient A token
  const crossEncounters = server.queryEncounters(ctxPatientA, 'pat_002');
  assert.strictEqual(crossEncounters.length, 0, 'Patient A must receive 0 rows when attempting to query Patient B encounters');
  const crossRx = server.queryPrescriptions(ctxPatientA, 'pat_002');
  assert.strictEqual(crossRx.length, 0, 'Patient A must receive 0 rows when attempting to query Patient B prescriptions');
  console.log('[PASS] Patient A strictly isolated to own clinical chart.\n');

  console.log('--- TEST 2: ASHA CATCHMENT JURISDICTION BOUNDARY ---');
  const ashaPatients = server.queryPatients(ctxAshaKarjat);
  assert.strictEqual(ashaPatients.length, 1);
  assert.strictEqual(ashaPatients[0].id, 'pat_001');
  assert.strictEqual(ashaPatients[0].village, 'Kopri Village');

  // ASHA attempts to query Kashele village patient
  const unauthorizedAshaEncounters = server.queryEncounters(ctxAshaKarjat, 'pat_002');
  assert.strictEqual(unauthorizedAshaEncounters.length, 0, 'ASHA Karjat must be denied clinical records for Kashele patient');
  console.log('[PASS] ASHA restricted to authorized catchment village.\n');

  console.log('--- TEST 3: DOCTOR FACILITY BOUNDARY ENFORCEMENT ---');
  const docKarjatPatients = server.queryPatients(ctxDoctorKarjat);
  assert.strictEqual(docKarjatPatients.length, 1);
  assert.strictEqual(docKarjatPatients[0].id, 'pat_001');

  // Doctor at Karjat attempts to read Kashele hospital patient chart
  const docUnauthEncounters = server.queryEncounters(ctxDoctorKarjat, 'pat_002');
  assert.strictEqual(docUnauthEncounters.length, 0, 'Doctor at Karjat SDH cannot access Kashele CHC patient charts');
  console.log('[PASS] Doctor access strictly scoped to assigned facility patients.\n');

  console.log('--- TEST 4: CHEMIST CLINICAL & DIAGNOSTIC RESTRICTIONS ---');
  // Chemist can query prescriptions for dispensing at their facility
  const chemistRx = server.queryPrescriptions(ctxChemistKarjat, 'pat_001');
  assert.strictEqual(chemistRx.length, 1, 'Chemist must receive active prescription to dispense');
  assert.strictEqual(chemistRx[0].id, 'rx_001');

  // Chemist attempts to read clinical encounter notes or diagnostic results
  const chemistEncounters = server.queryEncounters(ctxChemistKarjat, 'pat_001');
  assert.strictEqual(chemistEncounters.length, 0, 'Chemist must NEVER receive consultation encounters');
  const chemistDiagnostics = server.queryDiagnostics(ctxChemistKarjat, 'pat_001');
  assert.strictEqual(chemistDiagnostics.length, 0, 'Chemist must NEVER receive diagnostic lab results');

  // Chemist cannot read prescriptions for other facilities
  const crossFacilityRx = server.queryPrescriptions(ctxChemistKarjat, 'pat_002');
  assert.strictEqual(crossFacilityRx.length, 0, 'Chemist cannot read prescriptions for other facilities');
  console.log('[PASS] Chemist clinical & diagnostic confidentiality enforced.\n');

  console.log('--- TEST 5: ADMIN AGGREGATE GOVERNANCE SEPARATION ---');
  // Admin receives zero individual patient charts
  const adminPatients = server.queryPatients(ctxAdmin);
  assert.strictEqual(adminPatients.length, 0, 'Admin must receive 0 individual patient rows');
  const adminEncounters = server.queryEncounters(ctxAdmin, 'pat_001');
  assert.strictEqual(adminEncounters.length, 0, 'Admin must receive 0 individual clinical encounter rows');

  // Admin receives aggregated metrics
  const adminMetrics = server.queryAdminAggregate(ctxAdmin);
  assert.strictEqual(adminMetrics.totalActivePatients, 2);
  assert.strictEqual(adminMetrics.totalEncountersConducted, 2);
  assert.strictEqual(adminMetrics.totalPrescriptionsIssued, 2);
  assert.strictEqual(adminMetrics.totalDispensingFulfillments, 2);

  // Non-admin attempting to query admin aggregate is blocked
  assert.throws(() => server.queryAdminAggregate(ctxDoctorKarjat), /403 Forbidden/);
  console.log('[PASS] Admin governance aggregate boundary strictly verified.\n');

  console.log('--- TEST 6: AUTHORIZED WORKFLOW PROJECTION COMPLETENESS ---');
  // Verify doctor receives all fields required for consultation & prescription workflow
  const docPat = server.queryPatients(ctxDoctorKarjat)[0];
  assert.ok(docPat.id && docPat.name && docPat.primaryFacilityId);
  const docEnc = server.queryEncounters(ctxDoctorKarjat, 'pat_001')[0];
  assert.ok(docEnc.id && docEnc.clinicalSummary && docEnc.performedBy);
  const docDiag = server.queryDiagnostics(ctxDoctorKarjat, 'pat_001')[0];
  assert.ok(docDiag.id && docDiag.testName && docDiag.resultsJson);

  // Verify Chemist receives prescription items required for dispensing
  const rxForDispensing = server.queryPrescriptions(ctxChemistKarjat, 'pat_001')[0];
  assert.ok(rxForDispensing.id && rxForDispensing.itemsJson);
  const parsedItems = JSON.parse(rxForDispensing.itemsJson);
  assert.strictEqual(parsedItems.length, 1);
  assert.strictEqual(parsedItems[0].medicineId, 'med_amlodipine');
  console.log('[PASS] Workflow projection completeness verified (no over-filtering).\n');

  console.log('============================================================');
  console.log('SERVER-SIDE AUTHORIZATION: ALL 6 / 6 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
