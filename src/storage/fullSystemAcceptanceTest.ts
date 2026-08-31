/**
 * Full End-to-End Production Architecture Acceptance Test Suite.
 * Executes Phase 0, Phase 1, Phase 2, Phase 3, and Real-Time Consistency suites in sequence.
 */

import { testPhase0Migrations } from './migrationTest';
import { testPhase1Repositories } from './phase1Test';
import { testPhase2Auth } from '../services/phase2AuthTest';
import { testPhase3SyncEngine } from '../features/sync/phase3SyncTest';
import { runRealtimeConsistencyTests, RealtimeConsistencyReport } from '../features/validation/realtimeConsistencyTest';

export interface FullSystemHealthReport {
  overallSuccess: boolean;
  phase0Migrations: { success: boolean; appliedVersion: number; facilitiesCount: number; error?: string };
  phase1Repositories: { success: boolean; facilitiesCount: number; createdPatientId: string; familyCount: number; error?: string };
  phase2Auth: { success: boolean; patientIdGenerated: boolean; pinHashValid: boolean; correctPinAuth: boolean; storedSessionValid: boolean; error?: string };
  phase3Sync: { success: boolean; conflictFlagged: boolean; conflictCount: number; syncCycleExecuted: boolean; error?: string };
  realtimeConsistency: RealtimeConsistencyReport;
}

export async function runFullSystemAcceptanceTests(): Promise<FullSystemHealthReport> {
  const p0 = await testPhase0Migrations();
  const p1 = await testPhase1Repositories();
  const p2 = await testPhase2Auth();
  const p3 = await testPhase3SyncEngine();
  const realtimeReport = await runRealtimeConsistencyTests();

  const overallSuccess =
    p0.success &&
    p1.success &&
    p2.success &&
    p3.success &&
    realtimeReport.failedCount === 0;

  return {
    overallSuccess,
    phase0Migrations: {
      success: p0.success,
      appliedVersion: p0.appliedVersion,
      facilitiesCount: p0.facilitiesCount,
      error: p0.error,
    },
    phase1Repositories: {
      success: p1.success,
      facilitiesCount: p1.facilitiesCount,
      createdPatientId: p1.createdPatientId,
      familyCount: p1.familyCount,
      error: p1.error,
    },
    phase2Auth: {
      success: p2.success,
      patientIdGenerated: p2.patientIdGenerated,
      pinHashValid: p2.pinHashValid,
      correctPinAuth: p2.correctPinAuth,
      storedSessionValid: p2.storedSessionValid,
      error: p2.error,
    },
    phase3Sync: {
      success: p3.success,
      conflictFlagged: p3.conflictFlagged,
      conflictCount: p3.conflictCount,
      syncCycleExecuted: p3.syncCycleExecuted,
      error: p3.error,
    },
    realtimeConsistency: realtimeReport,
  };
}
