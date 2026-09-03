# Jan-Aarogya Medicine Inventory & Dispensing Architecture

**Version**: 1.0.0 (Production Core Architecture)  
**Security & Standard Alignment**: ABDM, FHIR R4 MedicationRequest/MedicationDispense, Ayushman Bharat HWC Guidelines  
**Database Engines**: PostgreSQL 15 (Supabase Cloud WAL) & SQLite 3.40+ (Client Local WAL)

---

## 1. Architectural Overview & Conceptual Hierarchy

Jan-Aarogya establishes a strict conceptual separation of clinical and supply chain primitives to eliminate parallel clinical truth and guarantee mathematical inventory integrity:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ MASTER MEDICINE CATALOGUE (public.medicines)                                │
│ Master drug list: generic_name, brand_name, strength, dosage_form, category │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ Scoped to Physical Facility
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ FACILITY INVENTORY (public.facility_medicines)                              │
│ Physical stock on hand: quantity_on_hand, reorder_level, availability_status│
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ Prescribed by Doctor
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ CLINICAL PRESCRIPTION & ITEM (public.prescriptions)                         │
│ Digital doctor orders: dosage, frequency, duration_days, quantity_prescribed│
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ Fulfilled by Pharmacist / Chemist
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ ATOMIC DISPENSATION (public.dispensing_records)                             │
│ Dispensation event: quantity_dispensed, quantity_remaining, idempotency_key │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ Immutable Transaction Ledger
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STOCK TRANSACTION LEDGER (public.medicine_stock_transactions)               │
│ Audit log: transaction_type, quantity, quantity_before, quantity_after, actor│
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Relational Schema Design

### 2.1 Master Medicines (`public.medicines`)
- **`id`**: Unique master key (e.g. `med_pcm_500`).
- **`generic_name`**: Standard INN generic drug title (e.g. *Paracetamol*).
- **`brand_name`**: Common commercial name or local trade alias (e.g. *Calpol / Dolo*).
- **`strength`**: Metric strength with units (e.g. *500mg*, *5mg*, *20.5g*).
- **`dosage_form`**: Standard dosage delivery vehicle (`Tablet`, `Capsule`, `Syrup`, `Injection`, `Sachet`).
- **`category`**: Clinical categorization (`Analgesic`, `Antibiotic`, `Antidiabetic`, `Antihypertensive`, `Electrolyte`).
- **`is_essential`**: Boolean flag indicating presence on WHO/NLEM National Essential Medicines List.

### 2.2 Facility Medicines (`public.facility_medicines`)
- **`id`**: Canonical key `fm_${facility_id}_${medicine_id}`.
- **`facility_id`**: Foreign key to `public.facilities(id)`.
- **`medicine_id`**: Foreign key to `public.medicines(id)`.
- **`quantity_on_hand`**: Live physical inventory count on premises.
- **`reorder_level`**: Threshold triggering `LOW_STOCK` alert (Default: 20 units).
- **`availability_status`**: Derived status enum (`AVAILABLE`, `LOW_STOCK`, `OUT_OF_STOCK`).
- **`version`**: Monotonic integer counter for distributed conflict resolution.

### 2.3 Medicine Stock Transactions (`public.medicine_stock_transactions`)
- **`id`**: Immutable ledger key `stx_${timestamp}_${rand}`.
- **`facility_id`**: Facility where stock movement occurred.
- **`medicine_id`**: Target medicine identifier.
- **`transaction_type`**: Ledger type (`RECEIPT`, `DISPENSE`, `ADJUSTMENT`, `RETURN`, `EXPIRED`, `DAMAGED`, `TRANSFER_IN`, `TRANSFER_OUT`).
- **`quantity`**: Signed integer change (+ for inward, - for outward).
- **`quantity_before`**: Verifiable baseline balance before transaction.
- **`quantity_after`**: Resulting balance following atomic commit.
- **`idempotency_key`**: Deduplication token guaranteeing single-execution semantics.
- **`actor_id` & `actor_role`**: Authenticated staff member executing movement.

### 2.4 Dispensing Records (`public.dispensing_records`)
- **`id`**: Dispensation key `disp_${timestamp}_${rand}`.
- **`prescription_id`**: Foreign key to `public.prescriptions(id)`.
- **`item_index`**: Zero-based array index of prescribed medicine item.
- **`patient_id`**: Foreign key to `public.patients(id)`.
- **`quantity_prescribed`**: Total units ordered by attending clinician.
- **`quantity_dispensed`**: Total cumulative units provided across dispensations.
- **`quantity_remaining`**: Remaining balance owed to patient.
- **`status`**: Fulfillment status (`PENDING`, `PARTIALLY_DISPENSED`, `DISPENSED`, `UNAVAILABLE`).

---

## 3. Concurrency & Atomicity Invariants

1. **Negative Inventory Forbidden**:
   - Both PostgreSQL (`CHECK (quantity_on_hand >= 0)`) and SQLite constraints forbid negative stock balances.
   - Any transaction attempting to decrement stock below 0 is rejected with `INSUFFICIENT_STOCK`.

2. **Server-Side Row-Level Locking (`FOR UPDATE`)**:
   - The PostgreSQL RPC `dispense_prescription_medicine` utilizes `SELECT ... FOR UPDATE` on `facility_medicines` rows.
   - Concurrent requests across hospital terminals are serialized at the database engine level.

3. **Client-Side SQLite Transactions (`withTransaction`)**:
   - On offline Android/iOS devices, `dispensingRepository.dispenseMedicine` wraps stock read, validation, quantity deduction, ledger insertion, dispensing record creation, and sync outbox staging within a single atomic SQLite transaction.

4. **Idempotency Deduplication**:
   - Double-taps or duplicate sync pushes presenting identical `idempotency_key` tokens return the existing record without duplicate deductions.

---

## 4. Care Obligations Integration

When a prescription item is `PARTIALLY_DISPENSED` or `UNAVAILABLE`:
1. `dispensingRepository` triggers `careObligationRepository.upsertObligation`.
2. A high-priority `MEDICATION_ADHERENCE` obligation is staged in SQLite.
3. The obligation surfaces on the Patient Reminders screen and the ASHA Worker daily visit queue so field workers ensure the patient receives the remaining medication balance upon restocking.
