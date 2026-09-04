import sqlite3
import json

con = sqlite3.connect(':memory:')
con.execute('PRAGMA foreign_keys = ON;')

# Read schema.ts or extract table creation
with open('src/storage/schema.ts', 'r', encoding='utf-8') as f:
    schema_ts = f.read()

# Let's extract SQL statements from schema_ts
import re
# Find all CREATE TABLE statements
create_tables = re.findall(r'CREATE TABLE IF NOT EXISTS [^;]+;', schema_ts, re.DOTALL)
print(f"Found {len(create_tables)} tables in schema.ts")

for sql in create_tables:
    try:
        con.execute(sql)
    except Exception as e:
        print(f"Error creating table: {e}\nSQL: {sql[:100]}")

# Print foreign keys of dispensing_records
print("\n--- PRAGMA foreign_key_list(dispensing_records) ---")
for row in con.execute('PRAGMA foreign_key_list(dispensing_records);'):
    print(row)

# Check foreign_keys status
print("\n--- PRAGMA foreign_keys ---")
for row in con.execute('PRAGMA foreign_keys;'):
    print(row)
