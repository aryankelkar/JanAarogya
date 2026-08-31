/**
 * FHIR R4 Profiles & Resource Types — Version 5.0.
 *
 * Provides typed definitions for FHIR R4 resources used in ABDM-aligned health information exchange.
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

export interface FHIRIdentifier {
  system?: string;
  value: string;
  use?: 'usual' | 'official' | 'temp' | 'secondary';
}

export interface FHIRHumanName {
  use?: 'usual' | 'official' | 'temp';
  text?: string;
  family?: string;
  given?: string[];
  prefix?: string[];
}

export interface FHIRCoding {
  system?: string;
  code: string;
  display?: string;
}

export interface FHIRCodeableConcept {
  coding?: FHIRCoding[];
  text?: string;
}

export interface FHIRReference {
  reference: string;
  display?: string;
  type?: string;
}

export interface FHIRQuantity {
  value: number;
  unit?: string;
  system?: string;
  code?: string;
}

export interface FHIRPeriod {
  start?: string;
  end?: string;
}

// 1. FHIR Patient Resource
export interface FHIRPatient {
  resourceType: 'Patient';
  id: string;
  identifier?: FHIRIdentifier[];
  active?: boolean;
  name?: FHIRHumanName[];
  telecom?: Array<{ system: 'phone' | 'email'; value: string; use?: 'home' | 'work' | 'mobile' }>;
  gender?: 'male' | 'female' | 'other' | 'unknown';
  birthDate?: string;
  address?: Array<{ text?: string; city?: string; district?: string; state?: string; postalCode?: string }>;
  managingOrganization?: FHIRReference;
}

// 2. FHIR Observation (Vitals / Lab Results)
export interface FHIRObservation {
  resourceType: 'Observation';
  id: string;
  status: 'registered' | 'preliminary' | 'final' | 'amended';
  category?: FHIRCodeableConcept[];
  code: FHIRCodeableConcept;
  subject: FHIRReference;
  encounter?: FHIRReference;
  effectiveDateTime?: string;
  issued?: string;
  performer?: FHIRReference[];
  valueQuantity?: FHIRQuantity;
  valueString?: string;
  interpretation?: FHIRCodeableConcept[];
  referenceRange?: Array<{ low?: FHIRQuantity; high?: FHIRQuantity; text?: string }>;
}

// 3. FHIR Condition (Clinical Diagnoses)
export interface FHIRCondition {
  resourceType: 'Condition';
  id: string;
  clinicalStatus?: FHIRCodeableConcept;
  verificationStatus?: FHIRCodeableConcept;
  category?: FHIRCodeableConcept[];
  code: FHIRCodeableConcept;
  subject: FHIRReference;
  encounter?: FHIRReference;
  onsetDateTime?: string;
  recordedDate?: string;
  recorder?: FHIRReference;
}

// 4. FHIR MedicationRequest (Prescriptions)
export interface FHIRMedicationRequest {
  resourceType: 'MedicationRequest';
  id: string;
  status: 'active' | 'completed' | 'cancelled' | 'draft';
  intent: 'order' | 'plan' | 'proposal';
  medicationCodeableConcept?: FHIRCodeableConcept;
  subject: FHIRReference;
  encounter?: FHIRReference;
  authoredOn?: string;
  requester?: FHIRReference;
  dosageInstruction?: Array<{ text?: string; timing?: { repeat?: { frequency?: number; period?: number; periodUnit?: string } } }>;
}

// 5. FHIR ServiceRequest (Diagnostic Orders / Referrals)
export interface FHIRServiceRequest {
  resourceType: 'ServiceRequest';
  id: string;
  status: 'draft' | 'active' | 'completed' | 'revoked';
  intent: 'order' | 'proposal' | 'plan';
  category?: FHIRCodeableConcept[];
  priority?: 'routine' | 'urgent' | 'asap' | 'stat';
  code: FHIRCodeableConcept;
  subject: FHIRReference;
  encounter?: FHIRReference;
  occurrenceDateTime?: string;
  authoredOn?: string;
  requester?: FHIRReference;
  performer?: FHIRReference[];
  reasonCode?: FHIRCodeableConcept[];
}

// 6. FHIR DiagnosticReport (Lab & Radiology Reports)
export interface FHIRDiagnosticReport {
  resourceType: 'DiagnosticReport';
  id: string;
  status: 'registered' | 'preliminary' | 'final' | 'amended';
  category?: FHIRCodeableConcept[];
  code: FHIRCodeableConcept;
  subject: FHIRReference;
  encounter?: FHIRReference;
  effectiveDateTime?: string;
  issued?: string;
  performer?: FHIRReference[];
  result?: FHIRReference[];
  conclusion?: string;
}

// 7. FHIR Encounter Resource
export interface FHIREncounter {
  resourceType: 'Encounter';
  id: string;
  status: 'planned' | 'arrived' | 'triaged' | 'in-progress' | 'finished' | 'cancelled';
  class: FHIRCoding;
  subject: FHIRReference;
  participant?: Array<{ individual?: FHIRReference }>;
  period?: FHIRPeriod;
  serviceProvider?: FHIRReference;
}

// 8. FHIR Bundle Container
export interface FHIRBundle {
  resourceType: 'Bundle';
  id: string;
  type: 'collection' | 'document' | 'transaction';
  timestamp: string;
  entry: Array<{ fullUrl?: string; resource: any }>;
}
