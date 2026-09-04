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

patient_id = "patient_1788277211215_i9njyej"
rx_id_1 = "rx_1788280673670_jtgnt"
rx_id_2 = "rx_1788381657891_a79j4"
facility_id = "fac_akl_sdh_akot"
med_id_1 = "med_pcm_500"
med_id_2 = "med_amox_500"

print("1. Inserting dispensing record into completely empty database:")
try:
    con.execute("""
        INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at, synced_at)
        VALUES ('dsp_1', ?, 0, ?, ?, ?, 10, 10, 0, 'DISPENSED', 'user_1', 'Ramesh', 'idem_1', NULL, 1, datetime('now'), datetime('now'), datetime('now'));
    """, (rx_id_1, patient_id, facility_id, med_id_1))
    print("Inserted successfully?")
except Exception as e:
    print(f"Failed as expected: {e}")

print("\n2. Check which parent is missing:")
for parent, pcol, pval in [
    ('patients', 'id', patient_id),
    ('prescriptions', 'id', rx_id_1),
    ('facilities', 'id', facility_id),
    ('medicines', 'id', med_id_1)
]:
    count = con.execute(f"SELECT COUNT(*) FROM {parent} WHERE {pcol} = ?", (pval,)).fetchone()[0]
    print(f"  {parent}: {count} rows with {pcol}={pval}")

print("\n3. Inserting patient...")
con.execute("""
    INSERT INTO patients (id, first_name, last_name, age, gender, village, demographics, registered_by_asha_id, created_at, updated_at)
    VALUES (?, 'Atharva', 'Kadam', 21, 'male', 'Akola', '{}', 'asha1', datetime('now'), datetime('now'));
""", (patient_id,))

print("4. Inserting facility...")
con.execute("""
    INSERT INTO facilities (id, name, type, district, block)
    VALUES (?, 'Akot SDH', 'SUB_DISTRICT_HOSPITAL', 'Akola', 'Akot');
""", (facility_id,))

print("5. Inserting medicine...")
con.execute("""
    INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
    VALUES (?, 'Paracetamol', 'Paracetamol', '500mg', 'tablet', 'essential', 'General', 1);
""", (med_id_1,))

print("6. Inserting encounter & prescription...")
enc_id = "enc_1788280673670_12wzm"
con.execute("""
    INSERT INTO encounters (id, patient_id, type, status, performed_by, actor_type, created_at, updated_at)
    VALUES (?, ?, 'consultation', 'completed', 'doc1', 'doctor', datetime('now'), datetime('now'));
""", (enc_id, patient_id))

con.execute("""
    INSERT INTO prescriptions (id, encounter_id, patient_id, doctor_id, items, created_at)
    VALUES (?, ?, ?, 'doc1', '[]', datetime('now'));
""", (rx_id_1, enc_id, patient_id))

print("7. Now inserting dispensing record:")
try:
    con.execute("""
        INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at, synced_at)
        VALUES ('dsp_1', ?, 0, ?, ?, ?, 10, 10, 0, 'DISPENSED', 'user_1', 'Ramesh', 'idem_1', NULL, 1, datetime('now'), datetime('now'), datetime('now'));
    """, (rx_id_1, patient_id, facility_id, med_id_1))
    print("  Dispensing record inserted successfully!")
except Exception as e:
    print(f"  Failed: {e}")

print("\n8. Now test what happens when prescriptionRepository.applyRemoteUpdate runs INSERT OR REPLACE INTO prescriptions:")
con.execute("""
    INSERT OR REPLACE INTO prescriptions (id, encounter_id, patient_id, doctor_id, items, created_at)
    VALUES (?, ?, ?, 'doc1', '[]', datetime('now'));
""", (rx_id_1, enc_id, patient_id))

disp_count = con.execute("SELECT COUNT(*) FROM dispensing_records;").fetchone()[0]
print(f"  Dispensing records remaining after INSERT OR REPLACE INTO prescriptions: {disp_count}")

# Re-insert dispensing record
con.execute("""
    INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at, synced_at)
    VALUES ('dsp_1', ?, 0, ?, ?, ?, 10, 10, 0, 'DISPENSED', 'user_1', 'Ramesh', 'idem_1', NULL, 1, datetime('now'), datetime('now'), datetime('now'));
""", (rx_id_1, patient_id, facility_id, med_id_1))
print("  Dispensing record re-inserted.")

print("\n9. Now test what happens when encounterRepository.applyRemoteUpdate runs INSERT OR REPLACE INTO encounters:")
con.execute("""
    INSERT OR REPLACE INTO encounters (id, patient_id, type, status, performed_by, actor_type, created_at, updated_at)
    VALUES (?, ?, 'consultation', 'completed', 'doc1', 'doctor', datetime('now'), datetime('now'));
""", (enc_id, patient_id))

rx_count = con.execute("SELECT COUNT(*) FROM prescriptions;").fetchone()[0]
disp_count2 = con.execute("SELECT COUNT(*) FROM dispensing_records;").fetchone()[0]
print(f"  Prescriptions remaining after INSERT OR REPLACE INTO encounters: {rx_count}")
print(f"  Dispensing records remaining after INSERT OR REPLACE INTO encounters: {disp_count2}")

