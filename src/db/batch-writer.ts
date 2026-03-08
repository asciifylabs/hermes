import type Database from 'better-sqlite3';

/**
 * Buffers writes and flushes them in a single transaction when the buffer
 * reaches batchSize or when the flush interval fires. Minimizes SD card / SSD I/O.
 */
export class BatchWriter<T extends Record<string, unknown>> {
  private buffer: T[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private insertStmt: Database.Statement;

  constructor(
    private db: Database.Database,
    tableName: string,
    columns: string[],
    private batchSize: number = 100,
    flushIntervalMs: number = 5000,
  ) {
    const placeholders = columns.map(() => '?').join(', ');
    const colList = columns.join(', ');
    this.insertStmt = db.prepare(
      `INSERT INTO ${tableName} (${colList}) VALUES (${placeholders})`
    );

    this.timer = setInterval(() => this.flush(), flushIntervalMs);

    // Store columns for extracting values in order
    this._columns = columns;
  }

  private _columns: string[];

  add(item: T): void {
    this.buffer.push(item);
    if (this.buffer.length >= this.batchSize) {
      this.flush();
    }
  }

  flush(): void {
    if (this.buffer.length === 0) return;
    const items = this.buffer.splice(0);
    const insertMany = this.db.transaction((rows: T[]) => {
      for (const row of rows) {
        const values = this._columns.map(col => row[col]);
        this.insertStmt.run(...values);
      }
    });
    insertMany(items);
  }

  close(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.flush();
  }
}
