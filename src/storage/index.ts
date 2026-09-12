/**
 * SQLite storage and repository exports.
 * Aligned with Architecture.md §7.
 */

export * from './database';
export * from './schema';
export * from './migrations';
export * from './referenceData';
export * from './repositories/syncQueueRepository';
export * from './repositories/facilityRepository';
export * from './repositories/accountPatientRepository';
export * from './repositories/patientRepository';
export * from './repositories/encounterRepository';
export * from './repositories/riskAssessmentRepository';
export * from './repositories/referralRepository';
export * from './repositories/referralStatusHistoryRepository';
export * from './repositories/prescriptionRepository';
export * from './repositories/consultationRepository';
export * from './repositories/followupRepository';
export * from './repositories/careGapRepository';
export * from './repositories/auditEventRepository';
export * from './repositories/notificationReminderRepository';
export * from './repositories/syncLogRepository';
export * from './repositories/profileRepository';
export * from './repositories/geographicRepository';
export * from './repositories/consultationDraftRepository';
export * from './repositories/visitDraftRepository';
export * from './repositories/medicineRepository';
export * from './repositories/diagnosticRepository';
export * from './repositories/dispensingRepository';
export * from './repositories/consentRepository';
export * from './repositories/clinicalDocumentRepository';
export * from './repositories/appointmentRepository';
export * from './repositories/careObligationRepository';
export * from './repositories/careNeedRepository';
export * from './repositories/referralCommunicationRepository';
export * from './repositories/careEpisodeRepository';
export * from './repositories/ashaTaskRepository';
export * from './fullSystemAcceptanceTest';
