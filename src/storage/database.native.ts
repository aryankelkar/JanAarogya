/**
 * Native SQLite Database connection and lifecycle management for Android & iOS.
 * Built on modern expo-sqlite (v15+) asynchronous API with WAL mode.
 * Aligned with Architecture.md §7 and Decisions.md §Local Storage.
 */

import * as SQLite from 'expo-sqlite';
import { logger } from '../core/logger';

const DB_NAME = 'jan_aarogya.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Get or initialize the singleton SQLite database instance.
 */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) {
    return dbInstance;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      logger.info('Database.native', `Opening SQLite database: ${DB_NAME}`);
      const db = await SQLite.openDatabaseAsync(DB_NAME);

      // Enable Write-Ahead Logging (WAL) for concurrent read/write performance
      await db.execAsync('PRAGMA journal_mode = WAL;');
      await db.execAsync('PRAGMA foreign_keys = ON;');
      await db.execAsync('PRAGMA busy_timeout = 5000;');

      dbInstance = db;
      logger.info('Database.native', 'SQLite database initialized with WAL and foreign keys enabled');
      return db;
    } catch (error) {
      logger.error('Database.native', 'Failed to initialize SQLite database', { error: String(error) });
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
  callback: (db: SQLite.SQLiteDatabase) => Promise<T>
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
    logger.info('Database.native', 'SQLite database closed');
  }
}
