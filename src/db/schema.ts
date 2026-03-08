import type Database from 'better-sqlite3';

/**
 * Create all application tables. Idempotent (uses IF NOT EXISTS).
 * All timestamp columns use TEXT type (ISO 8601 strings) for portability.
 */
export function createTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS telemetry_raw (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_mac TEXT NOT NULL,
      metric TEXT NOT NULL,
      value REAL NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_raw_device_ts
      ON telemetry_raw (device_mac, timestamp);

    CREATE TABLE IF NOT EXISTS telemetry_hourly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_mac TEXT NOT NULL,
      metric TEXT NOT NULL,
      hour TEXT NOT NULL,
      avg_value REAL NOT NULL,
      min_value REAL NOT NULL,
      max_value REAL NOT NULL,
      sample_count INTEGER NOT NULL,
      UNIQUE(device_mac, metric, hour)
    );

    CREATE TABLE IF NOT EXISTS telemetry_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_mac TEXT NOT NULL,
      metric TEXT NOT NULL,
      day TEXT NOT NULL,
      avg_value REAL NOT NULL,
      min_value REAL NOT NULL,
      max_value REAL NOT NULL,
      sample_count INTEGER NOT NULL,
      UNIQUE(device_mac, metric, day)
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mac TEXT NOT NULL UNIQUE,
      name TEXT,
      type TEXT,
      model TEXT,
      firmware TEXT,
      site TEXT,
      last_seen TEXT,
      raw_json TEXT
    );

    CREATE TABLE IF NOT EXISTS baselines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_mac TEXT NOT NULL,
      metric TEXT NOT NULL,
      hour_of_week INTEGER NOT NULL,
      avg_value REAL NOT NULL,
      stddev REAL NOT NULL DEFAULT 0,
      sample_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      UNIQUE(device_mac, metric, hour_of_week)
    );

    CREATE TABLE IF NOT EXISTS recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      severity TEXT NOT NULL,
      confidence REAL,
      title TEXT NOT NULL,
      detail TEXT,
      affected_devices TEXT,
      created_at TEXT NOT NULL,
      acted_on INTEGER DEFAULT 0,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS anomalies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_mac TEXT NOT NULL,
      metric TEXT NOT NULL,
      expected_value REAL,
      actual_value REAL,
      deviation REAL,
      detected_at TEXT NOT NULL,
      resolved_at TEXT,
      suppressed INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      events TEXT NOT NULL,
      secret TEXT NOT NULL,
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      webhook_id INTEGER NOT NULL,
      event TEXT NOT NULL,
      payload TEXT NOT NULL,
      status_code INTEGER,
      attempts INTEGER DEFAULT 0,
      last_attempt TEXT,
      delivered INTEGER DEFAULT 0,
      FOREIGN KEY (webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      site TEXT NOT NULL,
      analysis_type TEXT NOT NULL DEFAULT 'comprehensive',
      trigger_reason TEXT,
      queued_at TEXT NOT NULL,
      processed_at TEXT,
      expired INTEGER DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_analysis_queue_pending
      ON analysis_queue (processed_at) WHERE processed_at IS NULL AND expired = 0;
  `);
}
