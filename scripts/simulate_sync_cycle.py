import sqlite3
import re
import json

con = sqlite3.connect(':memory:')
con.execute('PRAGMA foreign_keys = ON;')

with open('src/storage/schema.ts', 'r', encoding='utf-8') as f:
    schema_ts = f.read()

create_tables = re.findall(r'CREATE TABLE IF NOT EXISTS [^;]+;', schema_ts, re.DOTALL)
for sql in create_tables:
    con.execute(sql)

# Exact patient data
patient_id = "patient_1788277211215_i9njyej"
now = "2026-09-02T21:16:18.776Z"

# 1. Seed facilities & medicines
facility_id = "fac_akl_sdh_akot"
con.execute("""
    INSERT INTO facilities (id, name, type, district, block, state)
    VALUES (?, 'Akot Sub-District Hospital', 'SUB_DISTRICT_HOSPITAL', 'Akola', 'Akot', 'Maharashtra');
""", (facility_id,))

con.execute("""
    INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
    VALUES ('med_pcm_500', 'Paracetamol', 'Crocin', '500 mg', 'tablet', 'Analgesic', 'Analgesic', 1);
""")

con.execute("""
    INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
    VALUES ('med_amox_500', 'Amoxicillin', 'Novamox', '500 mg', 'tablet', 'Antibiotic', 'Penicillin', 1);
""")

# 2. Insert patient
con.execute("""
    INSERT INTO patients (
        id, patient_identifier, first_name, last_name, age, gender, village,
        demographics, registered_by_asha_id, version, is_deleted, created_at, updated_at, synced_at
    ) VALUES (?, 'JA-AKO-398606', 'Atharva', 'Kadam', 21, 'male', 'Akola Gaothan', '{}', 'asha1', 1, 0, ?, ?, ?);
""", (patient_id, now, now, now))

# Remote encounters for this patient:
encounters = [
    {"id": "enc_1788280673670_12wzm", "patient_id": patient_id, "type": "consultation", "status": "completed", "performed_by": "doc1", "actor_type": "doctor"},
    {"id": "enc_1788381657891_t39ez", "patient_id": patient_id, "type": "consultation", "status": "completed", "performed_by": "doc1", "actor_type": "doctor"}
]

# Remote prescriptions for this patient:
prescriptions = [
    {
        "id": "rx_1788280673670_jtgnt",
        "encounter_id": "enc_1788280673670_12wzm",
        "patient_id": patient_id,
        "doctor_id": "doc1",
        "items": '[{"medicineName":"Paracetamol","dosage":"500 mg","frequency":"1-0-1","durationDays":5},{"medicineName":"Amoxicillin","dosage":"500 mg","frequency":"1-0-1","durationDays":5}]'
    },
    {
        "id": "rx_1788381657891_a79j4",
        "encounter_id": "enc_1788381657891_t39ez",
        "patient_id": patient_id,
        "doctor_id": "doc1",
        "items": '[{"medicineName":"Paracetamol","dosage":"500 mg","frequency":"1-0-1","durationDays":5}]'
    }
]

# Remote dispensing records:
dispensing_records = [
    {
        "id": "dsp_1788383715213_44x68",
        "prescription_id": "rx_1788381657891_a79j4",
        "item_index": 0,
        "patient_id": patient_id,
        "facility_id": facility_id,
        "medicine_id": "med_pcm_500",
        "quantity_prescribed": 10,
        "quantity_dispensed": 10,
        "quantity_remaining": 0,
        "status": "DISPENSED",
        "dispensed_by_id": "user1",
        "dispensed_by_name": "Ramesh Patil",
        "idempotency_key": "idem_1"
    },
    {
        "id": "dsp_1788383765293_zcm5k",
        "prescription_id": "rx_1788280673670_jtgnt",
        "item_index": 1,
        "patient_id": patient_id,
        "facility_id": facility_id,
        "medicine_id": "med_amox_500",
        "quantity_prescribed": 10,
        "quantity_dispensed": 10,
        "quantity_remaining": 0,
        "status": "DISPENSED",
        "dispensed_by_id": "user1",
        "dispensed_by_name": "Ramesh Patil",
        "idempotency_key": "idem_2"
    },
    {
        "id": "dsp_1788383778791_04ate",
        "prescription_id": "rx_1788280673670_jtgnt",
        "item_index": 0,
        "patient_id": patient_id,
        "facility_id": facility_id,
        "medicine_id": "med_pcm_500",
        "quantity_prescribed": 10,
        "quantity_dispensed": 10,
        "quantity_remaining": 0,
        "status": "DISPENSED",
        "dispensed_by_id": "user1",
        "dispensed_by_name": "Ramesh Patil",
        "idempotency_key": "idem_3"
    }
]

def run_sync_cycle(cycle_id):
    print(f"\n==================== SYNC CYCLE {cycle_id} ====================")
    # Step 2: Encounters
    print("Step 2: Syncing encounters using INSERT ... ON CONFLICT DO UPDATE...")
    for enc in encounters:
        con.execute("""
            INSERT INTO encounters (
                id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                facility_id = excluded.facility_id,
                type = excluded.type,
                status = excluded.status,
                performed_by = excluded.performed_by,
                actor_type = excluded.actor_type,
                version = excluded.version,
                is_deleted = excluded.is_deleted,
                updated_at = excluded.updated_at,
                synced_at = excluded.synced_at;
        """, (enc["id"], enc["patient_id"], facility_id, enc["type"], enc["status"], enc["performed_by"], enc["actor_type"], now, now, now))
    
    rx_count = con.execute("SELECT COUNT(*) FROM prescriptions;").fetchone()[0]
    disp_count = con.execute("SELECT COUNT(*) FROM dispensing_records;").fetchone()[0]
    print(f"  -> State right after Step 2: prescriptions={rx_count}, dispensing_records={disp_count}")

    # Step 7: Prescriptions
    print("Step 7: Syncing prescriptions using INSERT ... ON CONFLICT DO UPDATE...")
    for rx in prescriptions:
        con.execute("""
            INSERT INTO prescriptions (
                id, encounter_id, patient_id, doctor_id, items, notes, created_at, synced_at
            ) VALUES (?, ?, ?, ?, ?, 'notes', ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                encounter_id = excluded.encounter_id,
                patient_id = excluded.patient_id,
                doctor_id = excluded.doctor_id,
                items = excluded.items,
                notes = excluded.notes,
                synced_at = excluded.synced_at;
        """, (rx["id"], rx["encounter_id"], rx["patient_id"], rx["doctor_id"], rx["items"], now, now))
    
    rx_count2 = con.execute("SELECT COUNT(*) FROM prescriptions;").fetchone()[0]
    disp_count2 = con.execute("SELECT COUNT(*) FROM dispensing_records;").fetchone()[0]
    print(f"  -> State right after Step 7: prescriptions={rx_count2}, dispensing_records={disp_count2}")
    print(f"  -> [UI RENDER CHECK 2 - rx.notifySubscribers fired!] fulfillment sees dispensing_records={disp_count2} -> {'DISPENSED' if disp_count2 == 3 else 'TO COLLECT'}")

    # Step 12: Dispensing Records
    print("Step 12: Syncing dispensing records using INSERT ... ON CONFLICT DO UPDATE...")
    for dr in dispensing_records:
        try:
            con.execute("""
                INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at, synced_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    quantity_dispensed = excluded.quantity_dispensed,
                    quantity_remaining = excluded.quantity_remaining,
                    status = excluded.status,
                    updated_at = excluded.updated_at,
                    synced_at = excluded.synced_at;
            """, (dr["id"], dr["prescription_id"], dr["item_index"], dr["patient_id"], dr["facility_id"], dr["medicine_id"], dr["quantity_prescribed"], dr["quantity_dispensed"], dr["quantity_remaining"], dr["status"], dr["dispensed_by_id"], dr["dispensed_by_name"], dr["idempotency_key"], now, now, now))
        except Exception as e:
            print(f"  -> Step 12 FAILED on record {dr['id']}: {e}")

    disp_count3 = con.execute("SELECT COUNT(*) FROM dispensing_records;").fetchone()[0]
    print(f"  -> State after Step 12: dispensing_records={disp_count3}")
    print(f"  -> [UI RENDER CHECK 3 - disp.notifySubscribers fired!] fulfillment sees dispensing_records={disp_count3} -> {'DISPENSED' if disp_count3 == 3 else 'TO COLLECT'}")

# Run initial cycle
run_sync_cycle(1)
# Run second cycle (simulating the 5-second background sync)
run_sync_cycle(2)
# Run third cycle
run_sync_cycle(3)
