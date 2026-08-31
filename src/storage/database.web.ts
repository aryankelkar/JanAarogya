/**
 * Web-compatible SQLite Database Implementation.
 * Provides an in-memory / localStorage table store matching the Expo SQLite v15+ API.
 * Allows full execution of repositories on web browsers without native ExpoSQLite module.
 * Aligned with Architecture.md §7 and Decisions.md.
 */

import { logger } from '../core/logger';
import type { AppDatabase } from './database';

export interface WebQueryResult {
  changes?: number;
  lastInsertRowId?: number;
}

class WebSQLiteDatabase {
  private tables: Map<string, Array<Record<string, any>>> = new Map();
  private storageKeyPrefix = 'jan_aarogya_db_';

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(this.storageKeyPrefix)) {
          const tableName = key.replace(this.storageKeyPrefix, '');
          const data = JSON.parse(window.localStorage.getItem(key) || '[]');
          this.tables.set(tableName, data);
        }
      }
    } catch {
      // Fall back to pure in-memory
    }
  }

  private saveTable(tableName: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const data = this.tables.get(tableName) || [];
      window.localStorage.setItem(this.storageKeyPrefix + tableName, JSON.stringify(data));
    } catch {
      // Ignore quota errors on web
    }
  }

  private getOrCreateTable(tableName: string): Array<Record<string, any>> {
    const cleanName = tableName.trim().toLowerCase().replace(/[`"']/g, '');
    if (!this.tables.has(cleanName)) {
      this.tables.set(cleanName, []);
    }
    return this.tables.get(cleanName)!;
  }

  async execAsync(sql: string): Promise<void> {
    const statements = sql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const stmt of statements) {
      const lower = stmt.toLowerCase();

      // CREATE TABLE
      if (lower.startsWith('create table')) {
        const match = stmt.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-zA-Z0-9_`"']+)/i);
        if (match && match[1]) {
          const tableName = match[1].replace(/[`"']/g, '');
          this.getOrCreateTable(tableName);
        }
      }
      // DELETE FROM table (wipe)
      else if (lower.startsWith('delete from')) {
        const match = stmt.match(/delete\s+from\s+([a-zA-Z0-9_`"']+)/i);
        if (match && match[1]) {
          const tableName = match[1].replace(/[`"']/g, '').toLowerCase();
          this.tables.set(tableName, []);
          this.saveTable(tableName);
        }
      }
    }
  }

  async runAsync(sql: string, ...params: any[]): Promise<WebQueryResult> {
    const lower = sql.trim().toLowerCase();

    // INSERT INTO table (cols) VALUES (?, ?, ...)
    if (
      lower.startsWith('insert into') ||
      lower.startsWith('insert or replace into') ||
      lower.startsWith('insert or ignore into')
    ) {
      const match = sql.match(/insert\s+(?:or\s+replace\s+|or\s+ignore\s+)?into\s+([a-zA-Z0-9_`"']+)\s*\(([^)]+)\)/i);
      if (match && match[1] && match[2]) {
        const tableName = match[1].replace(/[`"']/g, '').toLowerCase();
        const cols = match[2].split(',').map((c) => c.trim().replace(/[`"']/g, ''));
        const table = this.getOrCreateTable(tableName);

        const row: Record<string, any> = {};
        cols.forEach((col, idx) => {
          row[col] = params[idx] !== undefined ? params[idx] : null;
        });

        // If ID exists, replace existing or push
        if (row.id) {
          const existingIdx = table.findIndex((r) => r.id === row.id);
          if (existingIdx >= 0) {
            table[existingIdx] = row;
          } else {
            table.push(row);
          }
        } else {
          table.push(row);
        }

        this.saveTable(tableName);
        return { changes: 1 };
      }
    }

    // UPDATE table SET col1 = ?, col2 = ? WHERE id = ?
    if (lower.startsWith('update')) {
      const match = sql.match(/update\s+([a-zA-Z0-9_`"']+)\s+set\s+(.+?)(?:\s+where\s+(.+))?$/i);
      if (match && match[1] && match[2]) {
        const tableName = match[1].replace(/[`"']/g, '').toLowerCase();
        const setClause = match[2];
        const whereClause = match[3] || '';
        const table = this.getOrCreateTable(tableName);

        const setAssignments = setClause.split(',').map((s) => s.trim());
        const setCols = setAssignments.map((a) => a.split('=')[0].trim().replace(/[`"']/g, ''));

        // Values for SET
        const setValues = params.slice(0, setCols.length);
        const whereValues = params.slice(setCols.length);

        let changes = 0;
        table.forEach((row) => {
          let matches = true;
          if (whereClause.toLowerCase().includes('id =') && whereValues.length > 0) {
            matches = row.id === whereValues[0];
          }

          if (matches) {
            setCols.forEach((col, idx) => {
              row[col] = setValues[idx] !== undefined ? setValues[idx] : null;
            });
            changes++;
          }
        });

        this.saveTable(tableName);
        return { changes };
      }
    }

    // DELETE FROM table WHERE id = ?
    if (lower.startsWith('delete from')) {
      const match = sql.match(/delete\s+from\s+([a-zA-Z0-9_`"']+)(?:\s+where\s+(.+))?$/i);
      if (match && match[1]) {
        const tableName = match[1].replace(/[`"']/g, '').toLowerCase();
        const whereClause = match[2] || '';
        let table = this.getOrCreateTable(tableName);

        if (!whereClause) {
          this.tables.set(tableName, []);
        } else if (whereClause.toLowerCase().includes('id =') && params.length > 0) {
          const targetId = params[0];
          table = table.filter((r) => r.id !== targetId);
          this.tables.set(tableName, table);
        }

        this.saveTable(tableName);
        return { changes: 1 };
      }
    }

    return { changes: 0 };
  }

  async getAllAsync<T>(sql: string, ...params: any[]): Promise<T[]> {
    const lower = sql.trim().toLowerCase();

    // Extract table name
    const match = sql.match(/from\s+([a-zA-Z0-9_`"']+)/i);
    if (!match || !match[1]) {
      return [];
    }

    const tableName = match[1].replace(/[`"']/g, '').toLowerCase();
    const table = this.getOrCreateTable(tableName);
    let results = [...table];

    // WHERE matching
    if (lower.includes('where')) {
      if (lower.includes('patient_id =') && params.length > 0) {
        results = results.filter((r) => r.patient_id === params[0]);
      } else if (lower.includes('encounter_id =') && params.length > 0) {
        results = results.filter((r) => r.encounter_id === params[0]);
      } else if (lower.includes('id =') && params.length > 0) {
        results = results.filter((r) => r.id === params[0]);
      } else if (lower.includes('resolved_at is null')) {
        results = results.filter((r) => !r.resolved_at);
      } else if (lower.includes('demographics like') && params.length > 0) {
        const searchTerm = String(params[0]).replace(/%/g, '').toLowerCase();
        results = results.filter((r) => {
          const demoStr = typeof r.demographics === 'string' ? r.demographics : JSON.stringify(r.demographics || {});
          return demoStr.toLowerCase().includes(searchTerm);
        });
      }
    }

    // ORDER BY
    if (lower.includes('order by')) {
      if (lower.includes('created_at desc') || lower.includes('updated_at desc') || lower.includes('detected_at desc')) {
        results.sort((a, b) => {
          const dateA = a.created_at || a.updated_at || a.detected_at || '';
          const dateB = b.created_at || b.updated_at || b.detected_at || '';
          return dateB.localeCompare(dateA);
        });
      } else if (lower.includes('created_at asc') || lower.includes('version asc')) {
        results.sort((a, b) => {
          const valA = a.created_at || a.version || 0;
          const valB = b.created_at || b.version || 0;
          return valA > valB ? 1 : -1;
        });
      }
    }

    return results as T[];
  }

  async getFirstAsync<T>(sql: string, ...params: any[]): Promise<T | null> {
    const rows = await this.getAllAsync<T>(sql, ...params);
    return rows.length > 0 ? rows[0] : null;
  }

  async withTransactionAsync<T>(callback: () => Promise<T>): Promise<T> {
    return await callback();
  }

  async closeAsync(): Promise<void> {
    // In-memory web cleanup
  }
}

let webDbInstance: WebSQLiteDatabase | null = null;

export async function getDatabase(): Promise<AppDatabase> {
  if (!webDbInstance) {
    logger.info('Database.web', 'Initializing web in-memory SQLite store');
    webDbInstance = new WebSQLiteDatabase();
  }
  return webDbInstance as unknown as AppDatabase;
}

export async function withTransaction<T>(
  callback: (db: AppDatabase) => Promise<T>
): Promise<T> {
  const db = await getDatabase();
  return await callback(db);
}

export async function closeDatabase(): Promise<void> {
  if (webDbInstance) {
    await webDbInstance.closeAsync();
    webDbInstance = null;
  }
}
