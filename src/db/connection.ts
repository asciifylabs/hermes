import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Initialize a SQLite database with WAL mode and performance pragmas.
 * Creates parent directories if they don't exist.
 */
export function initDatabase(dbPath: string, walMode: boolean = true): Database.Database {
  // Ensure parent directory exists
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);

  if (walMode) {
    db.pragma('journal_mode = WAL');
  }

  // Performance pragmas optimized for SD card / SSD
  db.pragma('synchronous = NORMAL');
  db.pragma('cache_size = -64000');        // 64MB cache
  db.pragma('temp_store = MEMORY');        // Temp tables in memory
  db.pragma('mmap_size = 268435456');      // 256MB memory-mapped I/O
  db.pragma('wal_autocheckpoint = 1000');  // Checkpoint every 1000 pages

  return db;
}

/**
 * Close the database cleanly.
 */
export function closeDatabase(db: Database.Database): void {
  db.close();
}
