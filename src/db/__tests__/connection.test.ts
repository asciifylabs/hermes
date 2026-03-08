import { describe, it, expect, afterEach } from 'vitest';
import { initDatabase, closeDatabase } from '../connection.js';
import Database from 'better-sqlite3';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `sentinel-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe('initDatabase', () => {
  const cleanupPaths: string[] = [];

  afterEach(() => {
    for (const p of cleanupPaths) {
      try { fs.unlinkSync(p); } catch {}
      try { fs.unlinkSync(p + '-wal'); } catch {}
      try { fs.unlinkSync(p + '-shm'); } catch {}
    }
    cleanupPaths.length = 0;
  });

  it('creates database with WAL journal mode by default', () => {
    const dbPath = tmpDbPath();
    cleanupPaths.push(dbPath);
    const db = initDatabase(dbPath);
    const result = db.pragma('journal_mode', { simple: true });
    expect(result).toBe('wal');
    db.close();
  });

  it('sets all performance pragmas', () => {
    const dbPath = tmpDbPath();
    cleanupPaths.push(dbPath);
    const db = initDatabase(dbPath);

    expect(db.pragma('synchronous', { simple: true })).toBe(1); // NORMAL = 1
    expect(db.pragma('cache_size', { simple: true })).toBe(-64000);
    expect(db.pragma('temp_store', { simple: true })).toBe(2); // MEMORY = 2
    expect(db.pragma('mmap_size', { simple: true })).toBe(268435456);
    expect(db.pragma('wal_autocheckpoint', { simple: true })).toBe(1000);

    db.close();
  });

  it('creates database without WAL mode when walMode=false', () => {
    const dbPath = tmpDbPath();
    cleanupPaths.push(dbPath);
    const db = initDatabase(dbPath, false);
    const result = db.pragma('journal_mode', { simple: true });
    expect(result).not.toBe('wal');
    db.close();
  });

  it('creates parent directories if they do not exist', () => {
    const nestedPath = path.join(os.tmpdir(), `sentinel-nested-${Date.now()}`, 'subdir', 'test.db');
    cleanupPaths.push(nestedPath);
    const db = initDatabase(nestedPath);
    expect(fs.existsSync(nestedPath)).toBe(true);
    db.close();
    // Cleanup the nested dirs
    fs.rmSync(path.dirname(path.dirname(nestedPath)), { recursive: true, force: true });
  });
});

describe('closeDatabase', () => {
  it('closes the database cleanly', () => {
    const dbPath = tmpDbPath();
    const db = initDatabase(dbPath);
    closeDatabase(db);
    // Attempting to use a closed database should throw
    expect(() => db.pragma('journal_mode')).toThrow();
    try { fs.unlinkSync(dbPath); } catch {}
    try { fs.unlinkSync(dbPath + '-wal'); } catch {}
    try { fs.unlinkSync(dbPath + '-shm'); } catch {}
  });
});
