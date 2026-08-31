/**
 * SQLite Database connection and lifecycle management.
 * Built on modern expo-sqlite (v15+) asynchronous API with WAL mode.
 * On Web platforms, Metro bundler resolves database.web.ts instead.
 * Aligned with Architecture.md §7 and Decisions.md §Local Storage.
 */

import * as SQLite from 'expo-sqlite';
import { logger } from '../core/logger';

const DB_NAME = 'jan_aarogya.db';

export interface AppDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: any[]): Promise<{ changes?: number; lastInsertRowId?: number }>;
  getAllAsync<T>(sql: string, ...params: any[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: any[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<AppDatabase> | null = null;

/**
 * Get or initialize the singleton SQLite database instance.
 */
export async function getDatabase(): Promise<AppDatabase> {
  if (dbInstance) {
    return dbInstance as unknown as AppDatabase;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      logger.info('Database', `Opening SQLite database: ${DB_NAME}`);
      const db = await SQLite.openDatabaseAsync(DB_NAME);

      // Enable Write-Ahead Logging (WAL) for concurrent read/write performance
      try {
        await db.execAsync('PRAGMA journal_mode = WAL;');
        await db.execAsync('PRAGMA foreign_keys = ON;');
        await db.execAsync('PRAGMA busy_timeout = 5000;');
      } catch (pragmaErr) {
        logger.warn('Database', 'Pragma configuration notice', { error: String(pragmaErr) });
      }

      dbInstance = db;
      logger.info('Database', 'SQLite database initialized with WAL and foreign keys enabled');
      return db as unknown as AppDatabase;
    } catch (error) {
      logger.error('Database', 'Failed to initialize SQLite database', { error: String(error) });
      initPromise = null;
      throw error;
    }
  })();

  return initPromise;
}

/**
 * Execute a batch of SQL queries within a single transaction.
 */
export async function withTransaction<T>(
  callback: (db: AppDatabase) => Promise<T>
): Promise<T> {
  const db = await getDatabase();
  let result: T;
  await db.withTransactionAsync(async () => {
    result = await callback(db);
  });
  return result!;
}

/**
 * Close database connection (used during testing or reset).
 */
export async function closeDatabase(): Promise<void> {
  if (dbInstance) {
    await dbInstance.closeAsync();
    dbInstance = null;
    initPromise = null;
    logger.info('Database', 'SQLite database closed');
  }
}
