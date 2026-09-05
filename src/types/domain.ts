/**
 * Domain entity types for Jan-Aarogya platform.
 * Aligned with Architecture.md §4, Decisions.md, and production normalized schema.
 */

export type UserRole = 'patient' | 'asha' | 'doctor' | 'admin' | 'chemist';

export type LanguageCode = 'en' | 'hi' | 'mr';

export type FacilityType =
  | 'sub_centre'
  | 'health_wellness_centre'
  | 'aam_sc'
  | 'aam_phc'
  | 'phc'
  | 'uphc'
  | 'chc'
  | 'uchc'
  | 'primary_health_unit'
  | 'mobile_medical_unit'
  | 'rural_hospital'
  | 'sub_district_hospital'
  | 'district_hospital'
  | 'general_hospital'
  | 'civil_hospital'
  | 'women_hospital'
  | 'government_medical_college'
  | 'medical_college_hospital'
  | 'super_specialty_hospital'
  | 'regional_referral_hospital'
  | 'cancer_hospital'
  | 'mental_hospital'
  | 'tb_hospital'
  | 'leprosy_hospital'
  | 'trauma_centre'
  | 'dental_college_hospital'
  | 'ayush_hospital'
  | 'ayush_facility';

export type FacilityOwnership =
  | 'government'
  | 'government_aided'
  | 'local_body'
  | 'trust'
  | 'private'
  | 'other';

export type FacilityStatus =
  | 'active'
  | 'inactive'
  | 'temporarily_closed'
  | 'under_construction'
  | 'unknown';

export type ProvenanceType = 'asha_entered' | 'patient_entered' | 'doctor_entered' | 'rule_engine';

export type CoordinateConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
export type LocationConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export interface UserLocation {
  latitude: number;
  longitude: number;
  source: 'gps' | 'saved' | 'locality' | 'district';
  confidence: LocationConfidence;
  label?: string;
}

export type CoverageStatus =
  | 'VERIFIED_INCLUDED'
  | 'PARTIALLY_COVERED'
  | 'NOT_YET_INGESTED'
  | 'SOURCE_UNAVAILABLE'
  | 'DUPLICATE_RESOLVED';

export type AreaType = 'RURAL' | 'URBAN';

export interface FacilitySourceRecord {
  id: string;
  facilityId: string;
  sourceAuthority: string;
  sourceRecordId: string;
  sourceName?: string;
  sourceUrl?: string;
  sourceDate?: string;
  lastSeenAt?: string;
  recordHash?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type FacilityActionType = 'VIEW_FACILITY' | 'CALL' | 'DIRECTIONS' | 'ROUTE_REFERRAL';

export interface Facility {
  id: string;
  facilityCode?: string;
  name: string;
  officialName?: string;
  normalizedName?: string;
  type: FacilityType;
  departmentAuthority?: string;
  ownership?: FacilityOwnership;
  status?: FacilityStatus;
  state?: string;
  district: string;
  districtCode?: string;
  taluka?: string;
  block: string;
  village?: string;
  locality?: string;
  address?: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  coordinateSource?: string;
  coordinateMethod?: string;
  coordinateConfidence?: CoordinateConfidence;
  coordinateVerifiedAt?: string;
  googlePlaceId?: string | null;
  placeIdVerifiedAt?: string | null;
  phone?: string | null;
  emergencyPhone?: string | null;
  email?: string | null;
  parentFacilityId?: string | null;
  referralLevel?: number; // 1 = Primary, 2 = Secondary, 3 = Tertiary, 4 = Specialized
  bedCapacity?: number | null;
  emergencyAvailable?: boolean | null;
  telemedicineAvailable?: boolean | null;
  diagnosticsAvailable?: string[] | null;
  pharmacyAvailable?: boolean | null;
  ambulanceAvailable?: boolean | null;
  womenServices?: boolean | null;
  maternalServices?: boolean | null;
  childServices?: boolean | null;
  specialistServices?: string[] | null;
  sourceName?: string;
  sourceAuthority?: string;
  sourceRecordId?: string;
  sourceUrl?: string | null;
  sourceReference?: string | null;
  sourceDate?: string | null;
  sourceLastUpdated?: string | null;
  importedAt?: string;
  retrievedAt?: string;
  verifiedAt?: string | null;
  coverageStatus?: CoverageStatus;
  areaType?: AreaType;
  version?: number;
  syncedAt?: string;
  lastSeenAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface User {
  id: string;
  role: UserRole;
  name: string;
  phone: string;
  language: LanguageCode;
  facilityId?: string;
  assignedCatchment?: string;
  assignedBlock?: string;
  administrativeScope?: string;
  staffIdentifier?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Profile {
  id: string;
  role: UserRole;
  name: string;
  email?: string;
  phone?: string;
  staffIdentifier?: string;
  specialization?: string;
  facilityId?: string;
  assignedCatchment?: string;
  assignedBlock?: string;
  administrativeScope?: string;
  status?: 'active' | 'suspended' | 'deactivated';
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PatientDemographics {
  firstName: string;
  lastName: string;
  age: number;
  gender: 'male' | 'female' | 'other';
  village: string;
  district?: string;
  taluka?: string;
  state?: string;
  address?: string;
  contactNumber?: string;
  abhaId?: string;
}

export interface Patient {
  id: string;
  patientIdentifier?: string; // Human-readable unique ID e.g. JA-RG-482917
  demographics: PatientDemographics;
  firstName?: string;
  lastName?: string;
  age?: number;
  gender?: 'male' | 'female' | 'other';
  village?: string;
  contactNumber?: string;
  abhaId?: string;
  householdId?: string;
  registeredByAshaId: string;
  primaryFacilityId?: string;
  assignedAshaId?: string;
  pinHash?: string;
  pinSalt?: string;
  failedAuthAttempts?: number;
  lockoutUntil?: string;
  credentialVersion?: number;
  pinUpdatedAt?: string;
  pinUpdatedBy?: string;
  version?: number;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountPatient {
  id: string;
  accountId: string;
  patientId: string;
  relationship: 'self' | 'spouse' | 'child' | 'parent' | 'dependent' | 'other';
  isPrimary: boolean;
  createdAt: string;
}

export interface Household {
  id: string;
  village: string;
  memberPatientIds: string[];
  createdAt: string;
}

export interface VitalValues {
  systolicBp?: number;
  diastolicBp?: number;
  heartRate?: number;
  spO2?: number;
  temperatureFahrenheit?: number;
  temperatureCelsius?: number;
  temperatureUnit?: 'C' | 'F';
  respiratoryRate?: number;
  bloodGlucoseMgDl?: number;
}

export interface Vitals {
  id: string;
  patientId: string;
  encounterId: string;
  recordedBy: string;
  provenance?: ProvenanceType;
  systolicBp?: number;
  diastolicBp?: number;
  heartRate?: number;
  spO2?: number;
  temperatureFahrenheit?: number;
  temperatureCelsius?: number;
  temperatureUnit?: 'C' | 'F';
  respiratoryRate?: number;
  bloodGlucoseMgDl?: number;
  values: VitalValues;
  version?: number;
  recordedAt: string;
}

export interface SymptomRecord {
  id: string;
  patientId: string;
  encounterId: string;
  description: string;
  severity: 'mild' | 'moderate' | 'severe';
  durationDays?: number;
  provenance?: ProvenanceType;
  recordedAt: string;
}

export type EncounterType = 'triage' | 'consultation' | 'followup';
export type EncounterStatus = 'in_progress' | 'completed' | 'cancelled';
export type EncounterMode = 'in_person' | 'telemedicine';
export type TeleconsultationMode = 'video' | 'voice' | 'chat';

export type ConsultationSessionStatus =
  | 'REQUESTED'
  | 'SCHEDULED'
  | 'READY'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'MISSED'
  | 'FAILED';

export type MediaConnectionStatus =
  | 'OFFLINE'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'RECONNECTING'
  | 'FAILED'
  | 'ENDED';

export interface TeleconsultationConsent {
  consentStatus: 'granted' | 'declined' | 'pending';
  consentTimestamp: string;
  consentActor: string;
  consultationId: string;
}

export interface TeleconsultationSession {
  id: string;
  patientId: string;
  clinicianId: string;
  referralId?: string;
  facilityId?: string;
  reason: string;
  status: ConsultationSessionStatus;
  mediaStatus: MediaConnectionStatus;
  mode: TeleconsultationMode;
  scheduledAt?: string;
  startedAt?: string;
  endedAt?: string;
  consent?: TeleconsultationConsent;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CareEpisodeStatus = 'ACTIVE' | 'RESOLVED' | 'CLOSED' | 'CANCELLED';
export type CareProgram = 'GENERAL' | 'MATERNAL' | 'CHILD' | 'NCD' | 'INFECTIOUS_DISEASE' | 'OTHER';
export type CareBlocker =
  | 'WAITING_FOR_PATIENT'
  | 'WAITING_FOR_DOCTOR'
  | 'WAITING_FOR_REFERRAL'
  | 'WAITING_FOR_FACILITY'
  | 'WAITING_FOR_INVESTIGATION'
  | 'WAITING_FOR_RESULT_REVIEW'
  | 'WAITING_FOR_MEDICINE'
  | 'WAITING_FOR_FOLLOWUP'
  | 'WAITING_FOR_TRANSPORT'
  | 'EMERGENCY_ACTION_REQUIRED'
  | 'RESOLVED';

export type AccessBarrierType =
  | 'TRAVEL_BURDEN'
  | 'TRANSPORT'
  | 'COST'
  | 'SPECIALIST_UNAVAILABLE'
  | 'DIAGNOSTIC_UNAVAILABLE'
  | 'MEDICINE_UNAVAILABLE'
  | 'CONNECTIVITY'
  | 'LANGUAGE'
  | 'PATIENT_UNAVAILABLE'
  | 'FACILITY_ACCESS'
  | 'OTHER';

export interface AccessBarrier {
  type: AccessBarrierType;
  description?: string;
  distanceKm?: number; // Optional quantitative parameter; TRAVEL_BURDEN is a composite factor of travel time, terrain, transit availability, cost, and distance
  reportedAt: string;
}

export interface CareEpisode {
  id: string;
  patientId: string;
  status: CareEpisodeStatus;
  severity: 'ROUTINE' | 'MODERATE' | 'HIGH' | 'EMERGENCY';
  careProgram: CareProgram;
  primaryCareNeed?: string;
  accessBarriers?: AccessBarrier[];
  currentBlocker: CareBlocker; // Derived/cached read projection
  startedAt: string;
  closedAt?: string;
  createdBy: string;
  createdByRole: UserRole;
  facilityId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export type AshaTaskType =
  | 'FOLLOW_UP_VISIT'
  | 'BP_MONITORING'
  | 'BLOOD_GLUCOSE_CHECK'
  | 'MEDICINE_COMPLIANCE'
  | 'DIAGNOSTIC_COORDINATION'
  | 'MATERNAL_OBSERVATION'
  | 'CHILD_IMMUNIZATION_CHECK'
  | 'SYMPTOM_ASSESSMENT';

export type AshaTaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'OVERDUE';

export interface AshaTask {
  id: string;
  patientId: string;
  careEpisodeId: string;
  assignedBy: string;
  assignedTo: string;
  taskType: AshaTaskType;
  title: string;
  instructions?: string;
  priority: 'ROUTINE' | 'URGENT' | 'HIGH';
  dueAt: string;
  status: AshaTaskStatus;
  completedAt?: string;
  sourceEncounterId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface Encounter {
  id: string;
  patientId: string;
  careEpisodeId?: string;
  facilityId?: string;
  type: EncounterType;
  status: EncounterStatus;
  mode?: EncounterMode;
  teleconsultationMode?: TeleconsultationMode;
  performedBy: string;
  actorType?: 'asha' | 'doctor' | 'patient';
  chiefComplaint?: string;
  clinicalNotes?: string;
  clinicalImpression?: string;
  impressionCertainty?: 'suspected' | 'provisional' | 'confirmed';
  treatmentPlan?: string;
  version?: number;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DraftAttachedDocument {
  localPath: string;
  mimeType: string;
  fileSize: number;
  checksum: string;
  width?: number;
  height?: number;
  base64Thumbnail?: string;
  remoteStorageKey?: string;
}

export interface ConsultationDraft {
  referralId: string;
  patientId: string;
  doctorId: string;
  chiefConcern?: string;
  examinationNotes?: string;
  clinicalImpression?: string;
  impressionCertainty?: 'suspected' | 'provisional' | 'confirmed';
  clinicalReasoning?: string;
  treatmentPlan: string;
  medications: PrescriptionItem[];
  followUpRequired: boolean;
  followUpInterval: string;
  followUpNotes: string;
  patientInstructions?: string;
  ashaFollowUpRequired?: boolean;
  ashaTaskNotes?: string;
  activeStep: number;
  lastSavedAt: string;
  attachedDocument?: DraftAttachedDocument | null;
  doctorVitals?: VitalValues;
  doctorTempUnit?: 'C' | 'F';
  doctorSymptoms?: Array<{ description: string; severity?: string; durationDays?: number }>;
  clinicalFocus?: string;
  consultationMode?: 'in_person' | 'telemedicine';
  teleconsultAssistance?: 'asha_assisted' | 'patient_independent';
  teleconsultStatus?: 'NOT_STARTED' | 'CONNECTING' | 'ACTIVE' | 'ENDED' | 'FAILED';
  // Backward-compatibility aliases
  assessment?: string;
  diagnosis?: string;
  customDiagnosisInput?: string;
}

export type RiskCategory = 'low' | 'moderate' | 'high' | 'emergency';

export type RiskTier = 'low' | 'medium' | 'high' | 'emergency';

export interface RiskAssessment {
  id: string;
  encounterId: string;
  patientId: string;
  tier: RiskTier;
  triggeredRules: string[];
  explanation: string;
  recommendedAction?: string;
  nextAction?: any;
  provenance?: ProvenanceType;
  createdAt: string;
}

export interface PrescriptionItem {
  medicineName: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions?: string;
}

export interface Prescription {
  id: string;
  encounterId: string;
  patientId: string;
  careEpisodeId?: string;
  doctorId: string;
  facilityId?: string;
  items: PrescriptionItem[];
  notes?: string;
  version?: number;
  createdAt: string;
}

export interface PrescriptionSummaryMedicine {
  medicineName: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions?: string;
  prescribedQuantity?: number;
  dispensedQuantity: number;
  fulfillmentStatus: 'TO_COLLECT' | 'PARTIALLY_GIVEN' | 'DISPENSED';
}

export type DocumentLifecycleStatus =
  | 'NOT_UPLOADED'
  | 'AVAILABLE'
  | 'AVAILABLE_OFFLINE'
  | 'UNAVAILABLE_OFFLINE';

export interface PrescriptionSummary {
  prescriptionId: string;
  encounterId: string;
  patientId: string;
  prescribedBy: string;
  facility: string;
  facilityId?: string;
  prescribedAt: string;
  medicines: PrescriptionSummaryMedicine[];
  clinicalInstructions?: string;
  followUp?: {
    dueDate: string;
    instructions?: string;
    status: string;
  };
  referral?: {
    toFacility: string;
    reason: string;
    status: string;
  };
  fulfillmentStatus: 'TO_COLLECT' | 'PARTIALLY_GIVEN' | 'DISPENSED';
  isFullyDispensed: boolean;
  isPartiallyDispensed: boolean;
  originalDocument?: ClinicalDocument | null;
  documentStatus: DocumentLifecycleStatus;
  documentStatusLabel: string;
}

export type ClinicalDocumentType =
  | 'PRESCRIPTION'
  | 'DIAGNOSTIC_REPORT'
  | 'DISCHARGE_SUMMARY'
  | 'CLINICAL_NOTE';

export interface ClinicalDocument {
  id: string;
  patientId: string;
  encounterId?: string;
  prescriptionId?: string;
  diagnosticOrderId?: string;
  careEpisodeId?: string;
  documentType: ClinicalDocumentType;
  localPath: string;
  remoteStorageKey?: string;
  mimeType: string;
  fileSize: number;
  checksum: string;
  capturedBy: string;
  uploadedRole?: 'PATIENT' | 'ASHA' | 'DOCTOR' | 'LAB_STAFF';
  reportDate?: string;
  sourceFacilityId?: string;
  sourceFacilityName?: string;
  verificationStatus?: 'NOT_VERIFIED' | 'VERIFIED';
  attachmentGroupId?: string;
  notes?: string;
  facilityId?: string;
  version: number;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export type ReferralStatus =
  | 'Created'
  | 'Routed'
  | 'Accepted'
  | 'Patient Reached'
  | 'In Consultation'
  | 'Consultation Completed'
  | 'Treatment Recorded'
  | 'Consulted'
  | 'Treatment'
  | 'Follow-up'
  | 'Completed'
  | 'Rejected'
  | 'Cancelled';

export interface ReferralStatusEntry {
  status: ReferralStatus;
  previousStatus?: ReferralStatus;
  changedBy: string;
  role: UserRole;
  facilityId?: string;
  timestamp: string;
  notes?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface ReferralStatusHistoryRecord {
  id: string;
  referralId: string;
  fromStatus: ReferralStatus;
  toStatus: ReferralStatus;
  changedById: string;
  facilityId?: string;
  notes?: string;
  createdAt: string;
}

export interface Referral {
  id: string;
  patientId: string;
  encounterId?: string;
  careEpisodeId?: string;
  createdBy: string;
  acceptedBy?: string;
  acceptedAt?: string;
  careNeedId?: string;
  redirectedBy?: string;
  redirectedAt?: string;
  redirectReason?: string;
  fromFacility: string;
  toFacility: string;
  fromFacilityId?: string;
  toFacilityId?: string;
  urgency?: 'routine' | 'urgent' | 'emergency';
  reason: string;
  status: ReferralStatus;
  currentStatus?: ReferralStatus;
  statusHistory: ReferralStatusEntry[];
  intakeDoctorId?: string;
  intakeFacilityId?: string;
  intakeAt?: string;
  routingActorId?: string;
  routingActorRole?: string;
  routingReason?: string;
  version?: number;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type FollowupStatus = 'pending' | 'completed' | 'missed';

export interface Followup {
  id: string;
  patientId: string;
  careEpisodeId?: string;
  referralId?: string;
  assignedAshaId?: string;
  dueDate: string;
  status: FollowupStatus;
  instructions?: string;
  version?: number;
  createdAt: string;
  updatedAt: string;
}

export type CareGapType = 'stalled_referral' | 'missed_followup' | 'overdue_triage';

export interface CareGap {
  id: string;
  patientId: string;
  facilityId?: string;
  assignedAshaId?: string;
  type: CareGapType;
  description: string;
  detectedAt: string;
  resolvedAt?: string;
  resolvedById?: string;
}

export interface AuditEvent {
  id: string;
  actorId: string;
  actorRole: UserRole;
  eventType: string;
  entityType: string;
  entityId: string;
  facilityId?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface NotificationReminder {
  id: string;
  recipientId: string;
  patientId?: string;
  type: 'appointment_reminder' | 'followup_due' | 'referral_update' | 'care_gap_alert' | 'sync_alert';
  title: string;
  body: string;
  status: 'unread' | 'read' | 'dismissed';
  scheduledFor: string;
  createdAt: string;
}

export interface SyncLogEntry {
  id: string;
  deviceId: string;
  entity: string;
  entityId: string;
  operation: 'insert' | 'update' | 'delete';
  syncedAt: string;
  status: 'success' | 'failed' | 'conflict';
}

// ============================================================================
// MEDICINE AVAILABILITY 5.0 DOMAIN TYPES
// ============================================================================
export type MedicineAvailabilityStatus = 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'UNKNOWN' | 'STALE';

export interface Medicine {
  id: string;
  genericName: string;
  brandName?: string;
  strength: string;
  dosageForm: string; // 'tablet' | 'syrup' | 'injection' | 'sachet' | 'inhaler'
  category: string; // 'Antibiotic' | 'Antihypertensive' | 'Antidiabetic' | 'Analgesic' | 'Maternal'
  therapeuticClass?: string;
  isEssential: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FacilityMedicine {
  id: string;
  facilityId: string;
  medicineId: string;
  quantityOnHand?: number;
  reorderLevel?: number;
  availableQuantity?: number | null;
  availabilityStatus: MedicineAvailabilityStatus;
  minimumStockLevel?: number | null;
  lastUpdatedAt: string;
  source: 'pharmacy_portal' | 'asha_reported' | 'district_sync';
  isActive: boolean;
  version?: number;
  medicine?: Medicine;
  facilityName?: string;
  facilityType?: string;
  facilityBlock?: string;
  facilityDistrict?: string;
}

export interface MedicineAvailabilitySearchResult {
  medicine: Medicine;
  facilityId: string;
  facilityName: string;
  facilityType: string;
  facilityBlock: string;
  facilityDistrict: string;
  status: MedicineAvailabilityStatus;
  availableQuantity?: number | null;
  lastUpdatedAt: string;
  freshnessText: string;
  isStale: boolean;
  distanceKm?: number;
}

// ============================================================================
// PHARMACY DISPENSING & STOCK LEDGER DOMAIN TYPES
// ============================================================================

export type DispensingStatus =
  | 'PENDING'
  | 'PARTIALLY_DISPENSED'
  | 'DISPENSED'
  | 'UNAVAILABLE'
  | 'CANCELLED';

export type StockTransactionType =
  | 'RECEIPT'
  | 'DISPENSE'
  | 'RETURN'
  | 'ADJUSTMENT'
  | 'EXPIRED'
  | 'DAMAGED'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT';

export interface MedicineStockTransaction {
  id: string;
  facilityId: string;
  medicineId: string;
  transactionType: StockTransactionType;
  quantity: number;
  quantityBefore: number;
  quantityAfter: number;
  referenceId?: string;
  actorId: string;
  actorRole: UserRole | string;
  deviceId?: string;
  idempotencyKey?: string;
  notes?: string;
  version?: number;
  createdAt: string;
  medicine?: Medicine;
  facilityName?: string;
}

export interface DispensingRecord {
  id: string;
  prescriptionId: string;
  itemIndex: number;
  patientId: string;
  facilityId: string;
  medicineId: string;
  quantityPrescribed: number;
  quantityDispensed: number;
  quantityRemaining: number;
  status: DispensingStatus;
  dispensedById: string;
  dispensedByName?: string;
  idempotencyKey?: string;
  notes?: string;
  version?: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
  medicine?: Medicine;
}

export interface PharmacyFulfillment {
  prescriptionId: string;
  patientId: string;
  facilityId?: string;
  items: {
    itemIndex: number;
    medicineName: string;
    dosage: string;
    frequency: string;
    durationDays: number;
    instructions?: string;
    quantityPrescribed: number;
    quantityDispensed: number;
    quantityRemaining: number;
    status: DispensingStatus;
    lastDispensedAt?: string;
    dispensedByName?: string;
  }[];
  overallStatus: DispensingStatus;
}

// ============================================================================
// DIAGNOSTIC COORDINATION 5.0 DOMAIN TYPES
// ============================================================================
export type DiagnosticCategory = 'laboratory' | 'radiology' | 'cardiology' | 'point_of_care';

export interface DiagnosticTest {
  id: string;
  name: string;
  code?: string; // LOINC or national code
  category: DiagnosticCategory;
  sampleType?: string; // 'blood' | 'urine' | 'none'
  standardTurnaroundHours: number;
  isCommon: boolean;
  description?: string;
}

export interface FacilityDiagnostic {
  id: string;
  facilityId: string;
  testId: string;
  isAvailable: boolean;
  estimatedTurnaroundHours: number;
  bookingRequired: boolean;
  priceInr: number; // 0 for government / free public services
  lastUpdatedAt: string;
  facilityName?: string;
  test?: DiagnosticTest;
}

export type DiagnosticOrderStatus =
  | 'ORDERED'
  | 'SCHEDULED'
  | 'SAMPLE_PENDING'
  | 'SAMPLE_COLLECTED'
  | 'PROCESSING'
  | 'RESULT_AVAILABLE'
  | 'VERIFIED'
  | 'REVIEWED'
  | 'ACTIONED'
  | 'CANCELLED'
  | 'FAILED'
  | 'UNABLE_TO_COMPLETE';

export interface DiagnosticResultItem {
  parameterName: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  isAbnormal?: boolean;
  flag?: 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL';
}

export interface DiagnosticOrder {
  id: string;
  patientId: string;
  encounterId?: string;
  careEpisodeId?: string;
  referralId?: string;
  testId: string;
  testName: string;
  orderedBy: string;
  orderingFacilityId: string;
  destinationFacilityId: string;
  status: DiagnosticOrderStatus;
  clinicalIndication: string;
  urgency: 'routine' | 'urgent' | 'emergency';
  scheduledAt?: string;
  sampleCollectedAt?: string;
  sampleCollectedBy?: string;
  resultsJson?: string;
  results?: DiagnosticResultItem[];
  resultSummary?: string;
  reportedAt?: string;
  reportedBy?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  resultSource?: string;
  doctorNotes?: string;
  cancellationReason?: string;
  attachments?: ClinicalDocument[];
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface AttachDiagnosticReportInput {
  diagnosticOrderId: string;
  patientId: string;
  careEpisodeId?: string;
  encounterId?: string;
  uploadedBy: string;
  uploadedRole: 'PATIENT' | 'ASHA' | 'DOCTOR' | 'LAB_STAFF';
  localPath: string;
  mimeType: string;
  fileSize: number;
  checksum: string;
  reportDate?: string;
  sourceFacilityId?: string;
  sourceFacilityName?: string;
  attachmentGroupId?: string;
  notes?: string;
}

export interface VerifyDiagnosticResultInput {
  orderId: string;
  doctorId: string;
  doctorRole: string;
  results: DiagnosticResultItem[];
  resultSummary: string;
  resultSource?: string;
  doctorNotes?: string;
  verifiedDocumentIds?: string[];
}

// ============================================================================
// ABDM CONSENT ARCHITECTURE DOMAIN TYPES
// ============================================================================
export type ConsentStatus = 'REQUESTED' | 'GRANTED' | 'DENIED' | 'EXPIRED' | 'REVOKED';
export type ConsentPurpose = 'CARE' | 'EMERGENCY' | 'REFERRAL' | 'PUBLIC_HEALTH';
export type ConsentResourceType = 'vitals' | 'encounters' | 'prescriptions' | 'diagnostics' | 'referrals' | 'all';

export interface PatientConsent {
  id: string;
  patientId: string;
  requesterId: string;
  requesterRole: UserRole;
  requesterFacilityId: string;
  purpose: ConsentPurpose;
  resourceTypes: ConsentResourceType[];
  status: ConsentStatus;
  validFrom: string;
  validTo: string;
  grantedAt?: string;
  grantedBy?: string;
  revokedAt?: string;
  revokedBy?: string;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// JAN-AAROGYA 10.0: CARE OBLIGATIONS & CLOSED-LOOP CARE COORDINATION
// ============================================================================

export type CareObligationType =
  | 'FOLLOW_UP'
  | 'APPOINTMENT'
  | 'DIAGNOSTIC'
  | 'DIAGNOSTIC_REVIEW'
  | 'REFERRAL'
  | 'MEDICATION_REVIEW'
  | 'MEDICATION_ADHERENCE'
  | 'MATERNAL_CARE'
  | 'CHILD_CARE'
  | 'CHRONIC_CARE'
  | 'TRIAGE_REVIEW'
  | 'ASHA_TASK';

export type CareObligationStatus =
  | 'PENDING'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'OVERDUE'
  | 'CANCELLED';

export interface CareObligation {
  id: string;
  patientId: string;
  type: CareObligationType;
  status: CareObligationStatus;
  clinicalUrgency: 'emergency' | 'urgent' | 'high' | 'routine';
  priority: number; // 1-100 (100 = emergency, 75 = urgent, 50 = high, 25 = routine)
  title: string;
  description: string;
  dueAt: string;
  overdueDays?: number;
  facilityId?: string;
  assignedRole: UserRole;
  sourceEntity: string;
  sourceEntityId: string;
  actionType: string;
  actionRoute?: string;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface NextStep {
  patientId: string;
  obligationId: string;
  type: CareObligationType;
  clinicalUrgency: 'emergency' | 'urgent' | 'high' | 'routine';
  title: string;
  explanation: string;
  dueAt: string;
  overdueText?: string;
  facilityId?: string;
  facilityName?: string;
  assignedRole: UserRole;
  sourceEntity: string;
  sourceEntityId: string;
  actionType: string;
  actionTitle: string;
  actionRoute?: string;
  status: CareObligationStatus;
  lastRecordedContext?: string;
  isUpToDate?: boolean;
}

export type AppointmentStatus =
  | 'REQUESTED'
  | 'SCHEDULED'
  | 'CHECKED_IN'
  | 'WAITING'
  | 'CALLED'
  | 'IN_CONSULTATION'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'CANCELLED';

export type AppointmentType = 'ROUTINE' | 'FOLLOW_UP' | 'REFERRAL' | 'DIAGNOSTIC' | 'EMERGENCY';

export interface Appointment {
  id: string;
  patientId: string;
  careEpisodeId?: string;
  facilityId: string;
  doctorId?: string;
  encounterId?: string;
  referralId?: string;
  department: string;
  appointmentType: AppointmentType;
  status: AppointmentStatus;
  scheduledAt: string;
  checkedInAt?: string;
  calledAt?: string;
  consultationStartedAt?: string;
  completedAt?: string;
  notes?: string;
  queueNumber?: number;
  estimatedWaitMinutes?: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
}

export type ReferralCommunicationEventType =
  | 'REFERRAL_CREATED'
  | 'REFERRAL_INTAKE_CONFIRMED'
  | 'ROUTING_FALLBACK_EXECUTED'
  | 'FACILITY_CONTACTED'
  | 'PATIENT_INFORMED'
  | 'PATIENT_REACHED'
  | 'APPOINTMENT_SCHEDULED'
  | 'PATIENT_ARRIVED'
  | 'CONSULTATION_STARTED'
  | 'CONSULTATION_COMPLETED';

export interface ReferralCommunication {
  id: string;
  referralId: string;
  patientId: string;
  actorId: string;
  actorRole: UserRole;
  facilityId?: string;
  eventType: ReferralCommunicationEventType;
  notes?: string;
  createdAt: string;
}

// =============================================================================
// CAPACITY-AWARE REFERRAL & FACILITY NAVIGATION DOMAIN TYPES
// =============================================================================

export type CapabilityType =
  | 'SERVICE'
  | 'RESOURCE'
  | 'DIAGNOSTIC'
  | 'SPECIALTY'
  | 'BED_TYPE'
  | 'EMERGENCY';

export interface FacilityCapability {
  id: string;
  facilityId: string;
  capabilityType: CapabilityType;
  capabilityCode: string;
  available: boolean;
  sourceUrl?: string | null;
  sourceDate?: string | null;
  verifiedAt?: string | null;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type CapacityType =
  | 'GENERAL_BED'
  | 'ICU_BED'
  | 'EMERGENCY_CAPACITY'
  | 'OXYGEN_BED';

export type CapacityStatus = 'AVAILABLE' | 'LIMITED' | 'FULL' | 'UNKNOWN';

export type ReceivingStatus = 'ACCEPTING' | 'LIMITED' | 'NOT_ACCEPTING' | 'UNKNOWN';

export interface FacilityCapacity {
  id: string;
  facilityId: string;
  capacityType: CapacityType;
  total: number;
  occupied: number;
  reserved: number;
  blocked: number;
  reportedAvailable: number;
  status: CapacityStatus;
  receivingStatus: ReceivingStatus;
  reportedAt: string;
  reportedBy?: string | null;
  source?: string;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface FacilityCapacityUpdate {
  id: string;
  facilityId: string;
  capacityType: CapacityType;
  previousValue: number;
  newValue: number;
  reportedBy: string;
  reportedAt: string;
  source: string;
  createdAt: string;
}

export type CareLevel = 'PRIMARY' | 'SECONDARY' | 'TERTIARY';

export type BedType = 'GENERAL_BED' | 'ICU_BED' | 'OXYGEN_BED' | 'NONE';

export interface CareNeed {
  id: string;
  patientId: string;
  encounterId?: string | null;
  referralId?: string | null;
  urgency: 'routine' | 'urgent' | 'emergency';
  careLevel: CareLevel;
  requiredService: string;
  requiredSpecialty: string;
  inpatientRequired: boolean;
  requiredBedType: BedType;
  oxygenRequired: boolean;
  ventilatorRequired: boolean;
  dialysisRequired: boolean;
  emergencyRequired: boolean;
  diagnosticRequirements: string[];
  notes?: string | null;
  createdBy: string;
  version?: number;
  createdAt: string;
  updatedAt: string;
}

export type FreshnessCategory = 'FRESH' | 'AGING' | 'STALE' | 'UNKNOWN';

export interface FacilityMatchCandidate {
  facility: Facility;
  rank: number;
  suitability: 'EXACT_MATCH' | 'SUITABLE' | 'PARTIAL' | 'UNSUITABLE';
  capabilityMatches: {
    serviceMatch: boolean;
    specialtyMatch: boolean;
    resourcesMatch: boolean;
    bedMatch: boolean;
    emergencyMatch: boolean;
  };
  capacityStatus: CapacityStatus;
  reportedAvailable?: number;
  receivingStatus: ReceivingStatus;
  freshness: FreshnessCategory;
  freshnessLabel: string;
  distanceKm?: number | null;
  distanceFormatted?: string;
  distanceConfidence?: LocationConfidence;
  positiveReasons: string[];
  warnings: string[];
  recommended: boolean;
  availableActions?: FacilityActionType[];
}
