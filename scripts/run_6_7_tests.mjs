/**
 * JAN-AAROGYA 6.7+: MASTER AUTOMATED TEST RUNNER.
 *
 * Runs all 14 new automated E2E test suites for Section 26:
 * 1. Clinical Encounter 2.0
 * 2. Clinical Data Integrity
 * 3. Clinical Safety & Triage
 * 4. Full Record Cross-Device Parity
 * 5. Sync Failure Recovery & Resilience
 * 6. Doctor Clinical Handoff
 * 7. Longitudinal Patient Record
 * 8. Referral Closed-Loop & FSM
 * 9. Diagnostic Coordination Closed-Loop
 * 10. Medicine Freshness & Availability
 * 11. Care Gap Evidence-Based Resolution
 * 12. Patient Identity Integrity & Safety
 * 13. Referral Metrics & Tab Invariants
 * 14. Offline State UX & Queue Observability
 */

import { spawnSync } from 'child_process';
import path from 'path';

const testSuites = [
  'test_doctor_consultation_atomicity_e2e.mjs',
  'test_navigation_integrity_7_5_e2e.mjs',
  'test_true_field_level_sync_integrity_e2e.mjs',
  'test_true_clinical_transaction_atomicity_e2e.mjs',
  'test_true_two_device_clinical_convergence_e2e.mjs',
  'test_orphan_clinical_record_detection_e2e.mjs',
  'test_clinical_encounter_e2e.mjs',
  'test_clinical_data_integrity_e2e.mjs',
  'test_clinical_safety_e2e.mjs',
  'test_full_record_cross_device_integrity_e2e.mjs',
  'test_clinical_sync_failure_recovery_e2e.mjs',
  'test_doctor_handoff_e2e.mjs',
  'test_longitudinal_record_integrity_e2e.mjs',
  'test_referral_closed_loop_e2e.mjs',
  'test_diagnostic_closed_loop_e2e.mjs',
  'test_medicine_freshness_e2e.mjs',
  'test_care_gap_evidence_e2e.mjs',
  'test_patient_identity_integrity_e2e.mjs',
  'test_referral_metrics_consistency_e2e.mjs',
  'test_offline_state_ux_e2e.mjs',
  'test_prescription_document_e2e.mjs',
  'test_care_obligations_10_0_e2e.mjs',
  'test_orchestration_10_1_e2e.mjs',
  'test_visit_loop_10_1_e2e.mjs',
  'test_cross_device_clinical_equivalence_10_1_e2e.mjs',
  'test_sync_observability_10_1_e2e.mjs',
  'test_identity_safety_10_1_e2e.mjs',
  'test_failure_journeys_10_1_e2e.mjs',
  'test_doctor_referral_routing_e2e.mjs',
  'test_sync_status_consistency_e2e.mjs',
  'test_supabase_auth_identity_e2e.mjs',
  'test_supabase_profile_mapping_e2e.mjs',
  'test_supabase_write_persistence_e2e.mjs',
  'test_supabase_read_persistence_e2e.mjs',
  'test_supabase_rls_e2e.mjs',
  'test_supabase_rehydration_e2e.mjs',
  'test_multi_device_auth_e2e.mjs',
  'test_multi_device_patient_e2e.mjs',
  'test_multi_device_asha_e2e.mjs',
  'test_multi_device_doctor_e2e.mjs',
  'test_multi_device_admin_e2e.mjs',
  'test_cloud_reconciliation_e2e.mjs',
  'test_sync_ack_integrity_e2e.mjs',
  'test_supabase_environment_consistency_e2e.mjs',
  'test_document_cloud_persistence_e2e.mjs',
  'test_auth_identity_reconciliation_e2e.mjs',
  'test_legacy_user_detection_e2e.mjs',
  'test_legacy_vs_new_account_e2e.mjs',
  'test_cross_device_auth_e2e.mjs',
  'test_cross_device_bootstrap_e2e.mjs',
  'test_patient_cross_device_e2e.mjs',
  'test_asha_cross_device_e2e.mjs',
  'test_doctor_cross_device_e2e.mjs',
  'test_bidirectional_cross_device_sync_e2e.mjs',
  'test_empty_device_bootstrap_e2e.mjs',
  'test_auth_rls_isolation_e2e.mjs',
  'test_clinical_ownership_integrity_e2e.mjs',
  'test_legacy_migration_e2e.mjs',
  'test_sync_truthfulness_e2e.mjs',
  'test_real_auth_identity_chain_e2e.mjs',
  'test_new_device_staff_login_e2e.mjs',
  'test_session_restoration_singleton_e2e.mjs',
  'test_current_vs_legacy_provisioning_e2e.mjs',
  'test_supabase_auth_application_user_link_e2e.mjs',
  'test_patient_cross_device_auth_e2e.mjs',
  'test_asha_cross_device_auth_e2e.mjs',
  'test_doctor_cross_device_auth_e2e.mjs',
  'test_empty_sqlite_bootstrap_e2e.mjs',
  'test_live_cross_device_rehydration_e2e.mjs',
  'test_real_device_cloud_hydration_e2e.mjs',
  'test_auth_identity_chain_e2e.mjs',
  'test_device_a_to_b_exact_record_e2e.mjs',
  'test_patient_cross_device_rehydration_e2e.mjs',
  'test_asha_cross_device_rehydration_e2e.mjs',
  'test_doctor_cross_device_rehydration_e2e.mjs',
  'test_rls_read_authorization_e2e.mjs',
  'test_bidirectional_device_convergence_e2e.mjs',
  'test_real_multidevice_cloud_integrity_e2e.mjs',
  'test_true_multidevice_auth_sync_e2e.mjs',
  'test_asha_auth_identity_chain_e2e.mjs',
  'test_asha_supabase_provisioning_e2e.mjs',
  'test_asha_legacy_reconciliation_e2e.mjs',
  'test_asha_cross_device_auth_e2e.mjs',
  'test_asha_cross_device_data_e2e.mjs',
  'test_asha_bidirectional_sync_e2e.mjs',
  'test_staff_id_immutability_e2e.mjs',
  'test_supabase_auth_authority_e2e.mjs',
  'test_rls_asha_authorization_e2e.mjs',
  'test_fresh_device_bootstrap_e2e.mjs',
  'test_doctor_referral_routing_complete_e2e.mjs',
  'test_5_second_sync_scheduler_e2e.mjs',
  'test_doctor_direct_intake_e2e.mjs',
  // Pharmacy, Medicine Inventory & Dispensing Test Suites (Phase 29)
  'test_chemist_auth_identity_e2e.mjs',
  'test_chemist_provisioning_e2e.mjs',
  'test_chemist_facility_authorization_e2e.mjs',
  'test_medicine_catalogue_e2e.mjs',
  'test_facility_inventory_e2e.mjs',
  'test_prescription_inventory_check_e2e.mjs',
  'test_full_dispensing_e2e.mjs',
  'test_partial_dispensing_e2e.mjs',
  'test_out_of_stock_e2e.mjs',
  'test_low_stock_e2e.mjs',
  'test_duplicate_dispensing_e2e.mjs',
  'test_wrong_patient_dispensing_e2e.mjs',
  'test_inventory_offline_sync_e2e.mjs',
  'test_inventory_multidevice_conflict_e2e.mjs',
  'test_inventory_atomicity_e2e.mjs',
  'test_inventory_rls_e2e.mjs',
  'test_inventory_fk_integrity_e2e.mjs',
  'test_inventory_localization_e2e.mjs',
  'test_inventory_voice_e2e.mjs',
  'test_chemist_cross_device_e2e.mjs',
];

console.log('============================================================');
console.log('JAN-AAROGYA: EXECUTING ALL 112 AUTOMATED E2E TEST SUITES');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('============================================================\n');

let passedSuites = 0;
let failedSuites = 0;

for (const suite of testSuites) {
  const suitePath = path.join(process.cwd(), 'scripts', suite);
  console.log(`>>> Running ${suite}...`);
  const result = spawnSync('node', [suitePath], { stdio: 'inherit', encoding: 'utf-8' });

  if (result.status === 0) {
    passedSuites++;
  } else {
    failedSuites++;
    console.error(`[FAIL] ${suite} exited with code ${result.status}`);
  }
}

console.log('\n============================================================');
console.log(`JAN-AAROGYA 6.7+ TEST RUN COMPLETE`);
console.log(`Total Suites: ${testSuites.length}`);
console.log(`Passed Suites: ${passedSuites}`);
console.log(`Failed Suites: ${failedSuites}`);
console.log(`Pass Rate: ${((passedSuites / testSuites.length) * 100).toFixed(1)}%`);
console.log('============================================================\n');

if (failedSuites > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
