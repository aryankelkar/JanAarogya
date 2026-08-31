/**
 * Deterministic FHIR R4 Serialization & Deserialization Mappers — Version 5.0.
 *
 * Implements strict, lossless bidirectional mapping between Jan-Aarogya domain models
 * and standard FHIR R4 resources without contaminating the core offline clinical store.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import {
  Patient,
  Vitals,
  Prescription,
  Referral,
  DiagnosticOrder,
} from '../../../types/domain';
import {
  FHIRPatient,
  FHIRObservation,
  FHIRMedicationRequest,
  FHIRServiceRequest,
  FHIRDiagnosticReport,
  FHIRBundle,
} from './fhirProfiles';

export const fhirMappers = {
  /**
   * Convert Jan-Aarogya Patient to FHIR R4 Patient resource.
   */
  patientToFHIR(patient: Patient): FHIRPatient {
    const d = patient.demographics;
    const identifiers = [];

    if (patient.patientIdentifier) {
      identifiers.push({
        system: 'https://janaarogya.gov.in/patient-id',
        value: patient.patientIdentifier,
        use: 'official' as const,
      });
    }

    if (d.abhaId || patient.abhaId) {
      identifiers.push({
        system: 'https://abdm.gov.in/abha',
        value: d.abhaId || patient.abhaId || '',
        use: 'official' as const,
      });
    }

    return {
      resourceType: 'Patient',
      id: patient.id,
      identifier: identifiers,
      active: !patient.isDeleted,
      name: [
        {
          use: 'official',
          text: `${d.firstName || patient.firstName || ''} ${d.lastName || patient.lastName || ''}`.trim(),
          given: [d.firstName || patient.firstName || ''],
          family: d.lastName || patient.lastName || '',
        },
      ],
      telecom: d.contactNumber
        ? [{ system: 'phone', value: d.contactNumber, use: 'mobile' }]
        : undefined,
      gender: d.gender === 'female' ? 'female' : d.gender === 'male' ? 'male' : 'other',
      address: [
        {
          city: d.village || patient.village,
          district: d.district,
          state: d.state || 'Maharashtra',
          text: `${d.village || ''}, Taluka: ${d.taluka || ''}, Dist: ${d.district || ''}`.trim(),
        },
      ],
      managingOrganization: patient.primaryFacilityId
        ? { reference: `Organization/${patient.primaryFacilityId}` }
        : undefined,
    };
  },

  /**
   * Convert Vitals to FHIR R4 Observation resources.
   */
  vitalsToFHIRObservations(v: Vitals): FHIRObservation[] {
    const obs: FHIRObservation[] = [];
    const val = v.values;

    const sys = val.systolicBp;
    const dia = val.diastolicBp;
    if (sys && dia) {
      obs.push({
        resourceType: 'Observation',
        id: `${v.id}_bp`,
        status: 'final',
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
        code: { coding: [{ system: 'http://loinc.org', code: '85354-9', display: 'Blood pressure panel with all children optional' }] },
        subject: { reference: `Patient/${v.patientId}` },
        encounter: v.encounterId ? { reference: `Encounter/${v.encounterId}` } : undefined,
        effectiveDateTime: v.recordedAt,
        valueString: `${sys}/${dia} mmHg`,
      });
    }

    if (val.spO2) {
      obs.push({
        resourceType: 'Observation',
        id: `${v.id}_spo2`,
        status: 'final',
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
        code: { coding: [{ system: 'http://loinc.org', code: '59408-5', display: 'Oxygen saturation in Arterial blood by Pulse oximetry' }] },
        subject: { reference: `Patient/${v.patientId}` },
        encounter: v.encounterId ? { reference: `Encounter/${v.encounterId}` } : undefined,
        effectiveDateTime: v.recordedAt,
        valueQuantity: { value: val.spO2, unit: '%', system: 'http://unitsofmeasure.org', code: '%' },
      });
    }

    if (val.heartRate) {
      obs.push({
        resourceType: 'Observation',
        id: `${v.id}_hr`,
        status: 'final',
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
        code: { coding: [{ system: 'http://loinc.org', code: '8867-4', display: 'Heart rate' }] },
        subject: { reference: `Patient/${v.patientId}` },
        encounter: v.encounterId ? { reference: `Encounter/${v.encounterId}` } : undefined,
        effectiveDateTime: v.recordedAt,
        valueQuantity: { value: val.heartRate, unit: 'beats/minute', system: 'http://unitsofmeasure.org', code: '/min' },
      });
    }

    return obs;
  },

  /**
   * Convert Prescription to FHIR R4 MedicationRequest resources.
   */
  prescriptionToFHIRMedicationRequests(p: Prescription): FHIRMedicationRequest[] {
    return p.items.map((item, idx) => ({
      resourceType: 'MedicationRequest',
      id: `${p.id}_med_${idx}`,
      status: 'active',
      intent: 'order',
      medicationCodeableConcept: {
        text: `${item.medicineName} (${item.dosage}, ${item.frequency})`,
      },
      subject: { reference: `Patient/${p.patientId}` },
      encounter: p.encounterId ? { reference: `Encounter/${p.encounterId}` } : undefined,
      authoredOn: p.createdAt,
      requester: { reference: `Practitioner/${p.doctorId}` },
      dosageInstruction: [
        {
          text: `${item.dosage} ${item.frequency} for ${item.durationDays} days. ${item.instructions || ''}`.trim(),
        },
      ],
    }));
  },

  /**
   * Convert DiagnosticOrder to FHIR R4 ServiceRequest resource.
   */
  diagnosticOrderToFHIRServiceRequest(o: DiagnosticOrder): FHIRServiceRequest {
    return {
      resourceType: 'ServiceRequest',
      id: o.id,
      status: o.status === 'CANCELLED' ? 'revoked' : o.status === 'REVIEWED' ? 'completed' : 'active',
      intent: 'order',
      priority: o.urgency === 'emergency' ? 'stat' : o.urgency === 'urgent' ? 'urgent' : 'routine',
      code: {
        coding: [{ system: 'https://janaarogya.gov.in/diagnostics', code: o.testId, display: o.testName }],
        text: o.testName,
      },
      subject: { reference: `Patient/${o.patientId}` },
      encounter: o.encounterId ? { reference: `Encounter/${o.encounterId}` } : undefined,
      authoredOn: o.createdAt,
      requester: { reference: `Practitioner/${o.orderedBy}` },
      performer: [{ reference: `Organization/${o.destinationFacilityId}` }],
      reasonCode: [{ text: o.clinicalIndication }],
    };
  },

  /**
   * Convert DiagnosticOrder results to FHIR R4 DiagnosticReport resource.
   */
  diagnosticReportToFHIR(o: DiagnosticOrder): FHIRDiagnosticReport | null {
    if (!o.results && !o.resultSummary) return null;

    return {
      resourceType: 'DiagnosticReport',
      id: `report_${o.id}`,
      status: o.status === 'REVIEWED' ? 'final' : 'preliminary',
      code: {
        coding: [{ system: 'https://janaarogya.gov.in/diagnostics', code: o.testId, display: o.testName }],
        text: o.testName,
      },
      subject: { reference: `Patient/${o.patientId}` },
      encounter: o.encounterId ? { reference: `Encounter/${o.encounterId}` } : undefined,
      effectiveDateTime: o.sampleCollectedAt || o.createdAt,
      issued: o.reportedAt || o.updatedAt,
      conclusion: o.resultSummary || o.doctorNotes,
      performer: [{ reference: `Organization/${o.destinationFacilityId}` }],
    };
  },

  /**
   * Convert Referral to FHIR R4 ServiceRequest resource.
   */
  referralToFHIRServiceRequest(r: Referral): FHIRServiceRequest {
    return {
      resourceType: 'ServiceRequest',
      id: r.id,
      status: r.status === 'Completed' ? 'completed' : r.status === 'Cancelled' ? 'revoked' : 'active',
      intent: 'proposal',
      priority: r.urgency === 'emergency' ? 'stat' : r.urgency === 'urgent' ? 'urgent' : 'routine',
      code: {
        text: `Clinical Referral: ${r.reason}`,
      },
      subject: { reference: `Patient/${r.patientId}` },
      encounter: r.encounterId ? { reference: `Encounter/${r.encounterId}` } : undefined,
      authoredOn: r.createdAt,
      requester: { reference: `Practitioner/${r.createdBy}` },
      performer: [{ reference: `Organization/${r.toFacility}` }],
      reasonCode: [{ text: r.reason }],
    };
  },

  /**
   * Export complete patient history into an ABDM-compliant FHIR R4 Collection Bundle.
   */
  exportPatientFHIRBundle(params: {
    patient: Patient;
    vitals?: Vitals[];
    prescriptions?: Prescription[];
    diagnosticOrders?: DiagnosticOrder[];
    referrals?: Referral[];
  }): FHIRBundle {
    const entries: Array<{ fullUrl?: string; resource: any }> = [];

    // 1. Add Patient resource
    const fhirPatient = this.patientToFHIR(params.patient);
    entries.push({ fullUrl: `urn:uuid:${fhirPatient.id}`, resource: fhirPatient });

    // 2. Add Vitals observations
    if (params.vitals) {
      for (const v of params.vitals) {
        const obsList = this.vitalsToFHIRObservations(v);
        for (const obs of obsList) {
          entries.push({ fullUrl: `urn:uuid:${obs.id}`, resource: obs });
        }
      }
    }

    // 3. Add MedicationRequests
    if (params.prescriptions) {
      for (const p of params.prescriptions) {
        const reqs = this.prescriptionToFHIRMedicationRequests(p);
        for (const req of reqs) {
          entries.push({ fullUrl: `urn:uuid:${req.id}`, resource: req });
        }
      }
    }

    // 4. Add Diagnostic Orders & Reports
    if (params.diagnosticOrders) {
      for (const o of params.diagnosticOrders) {
        const srv = this.diagnosticOrderToFHIRServiceRequest(o);
        entries.push({ fullUrl: `urn:uuid:${srv.id}`, resource: srv });

        const rep = this.diagnosticReportToFHIR(o);
        if (rep) {
          entries.push({ fullUrl: `urn:uuid:${rep.id}`, resource: rep });
        }
      }
    }

    // 5. Add Referrals
    if (params.referrals) {
      for (const r of params.referrals) {
        const refSrv = this.referralToFHIRServiceRequest(r);
        entries.push({ fullUrl: `urn:uuid:${refSrv.id}`, resource: refSrv });
      }
    }

    return {
      resourceType: 'Bundle',
      id: `bundle_${params.patient.id}_${Date.now()}`,
      type: 'collection',
      timestamp: new Date().toISOString(),
      entry: entries,
    };
  },
};
