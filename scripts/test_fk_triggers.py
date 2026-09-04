import sqlite3
import re

con = sqlite3.connect(':memory:')
con.execute('PRAGMA foreign_keys = ON;')

with open('src/storage/schema.ts', 'r', encoding='utf-8') as f:
    schema_ts = f.read()

create_tables = re.findall(r'CREATE TABLE IF NOT EXISTS [^;]+;', schema_ts, re.DOTALL)
for sql in create_tables:
    con.execute(sql)

# Helper to test insert
def try_dispense(rx_id, pat_id, fac_id, med_id):
    try:
        con.execute("""
            INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, version, created_at, updated_at)
            VALUES ('dsp_test', ?, 0, ?, ?, ?, 10, 10, 0, 'DISPENSED', 'user_1', 1, datetime('now'), datetime('now'));
        """, (rx_id, pat_id, fac_id, med_id))
        print("  -> Success")
        con.execute("DELETE FROM dispensing_records WHERE id = 'dsp_test';")
    except Exception as e:
        print(f"  -> Error: {e}")

# Insert baseline
con.execute("INSERT INTO patients (id, first_name, last_name, age, gender, village, demographics, registered_by_asha_id, created_at, updated_at) VALUES ('pat_1', 'Atharva', 'K', 21, 'm', 'Akola', '{}', 'asha1', datetime('now'), datetime('now'));")
con.execute("INSERT INTO encounters (id, patient_id, type, status, performed_by, actor_type, created_at, updated_at) VALUES ('enc_1', 'pat_1', 'consultation', 'completed', 'doc1', 'doctor', datetime('now'), datetime('now'));")
con.execute("INSERT INTO prescriptions (id, encounter_id, patient_id, doctor_id, items, created_at) VALUES ('rx_1', 'enc_1', 'pat_1', 'doc1', '[]', datetime('now'));")
con.execute("INSERT INTO facilities (id, name, type, district, block) VALUES ('fac_1', 'Hospital', 'SDH', 'Akola', 'Akot');")
con.execute("INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential) VALUES ('med_1', 'Paracetamol', 'Calpol', '500mg', 'tablet', 'essential', 'General', 1);")

print("Valid parents test:")
try_dispense('rx_1', 'pat_1', 'fac_1', 'med_1')

print("\nMissing prescription_id test:")
try_dispense('rx_missing', 'pat_1', 'fac_1', 'med_1')

print("\nMissing patient_id test:")
try_dispense('rx_1', 'pat_missing', 'fac_1', 'med_1')

print("\nMissing facility_id test:")
try_dispense('rx_1', 'pat_1', 'fac_missing', 'med_1')

print("\nMissing medicine_id test:")
try_dispense('rx_1', 'pat_1', 'fac_1', 'med_missing')
