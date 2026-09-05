# Jan-Aarogya — Current Medicine & Inventory Workflow Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/storage/repositories/medicineRepository.ts`, `dispensingRepository.ts`, `ChemistDispensingScreen.tsx`, Supabase RPC `dispense_prescription_medicine`  

---

## 1. Inventory & Dispensing Data Model

```text
medicines (Global Catalog)
  │
  ├──► facility_medicines (Facility Stock on Hand, Reorder Level)
  │      │
  │      └──► medicine_stock_transactions (Auditable Movement Ledger)
  │
  └──► dispensing_records (Prescription Fulfillment Tracking)
```

### Table Roles:
1. `medicines`: Global catalog with generic name, strength, dosage form, category, essential flag.
2. `facility_medicines`: Per-hospital/PHC physical inventory. `quantity_on_hand` constrained to `CHECK (quantity_on_hand >= 0)`.
3. `medicine_stock_transactions`: Immutable audit ledger recording `RECEIPT`, `DISPENSE`, `RETURN`, `ADJUSTMENT` with before/after balances.
4. `dispensing_records`: Records each dispensation against a prescription item with `quantity_prescribed`, `quantity_dispensed`, `quantity_remaining`, and `status`.

---

## 2. Server-Side Atomic Dispensing RPC

When a chemist dispenses medicine, the transaction is executed by the PostgreSQL function:
`public.dispense_prescription_medicine()`

### Security & Invariant Enforcements:
- **Authorization**: Caller must have role `'chemist'` or `'admin'` in `profiles`. Chemist must match `facility_id`.
- **Row-Level Locking**:
  ```sql
  SELECT * INTO v_stock_row
  FROM public.facility_medicines
  WHERE facility_id = p_facility_id AND medicine_id = p_medicine_id
  FOR UPDATE;
  ```
  Guarantees that concurrent attempts to dispense from the same batch are strictly serialized.
- **Stock Floor Guard**:
  ```sql
  IF v_stock_row.quantity_on_hand < p_quantity_to_dispense THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: Requested % units, but only % available on hand.', ...;
  END IF;
  ```
- **Cumulative Quantity Guard**: Asserts cumulative dispensed across all records cannot exceed prescribed quantity.
- **Idempotency**: Caller provides `p_idempotency_key`. If already processed, returns existing outcome without double-deducting stock.

---

## 3. Partial Dispensing & Obligation Tracking

### Fulfillment Status Determination:
```typescript
if (totalDispensed >= authoritativePrescribed && totalDispensed > 0) {
  status = 'DISPENSED';
} else if (totalDispensed > 0) {
  status = 'PARTIALLY_DISPENSED'; // Active obligation: balance remains
} else {
  status = 'PENDING';
}
```

### Critical Gap in `careObligationRepository.ts`:
- Currently, when `overallStatus === 'PARTIALLY_DISPENSED'`, it produces:
  ```typescript
  id: `obl_rx_disp_${rx.id}`
  ```
  with generic description: `"Collect the remaining medication from pharmacy."`
- **Required Improvement**: The obligation must be deterministically generated per item:
  ```text
  obl_rx_<prescriptionId>_item_<itemIndex>
  ```
  stating exact remaining count (e.g. "20 tablets remaining to collect").

---

## 4. 60-Second Stability Test Verification

- In earlier versions, patient UI oscillated between `TO_COLLECT` and `DISPENSED` due to background sync overwriting local dispensing records with stale snapshots.
- Hardening in `dispensingRepository.applyRemoteUpdate()` with `ON CONFLICT(id) DO UPDATE SET` and local-first cache priority has stabilized the state.
- Ongoing invariant: After dispensing, patient screen must remain stable in `PARTIALLY_GIVEN` or `DISPENSED` for >= 60 seconds without flickering.
