export class EventBuffer<T> {
  private buffer: T[] = [];

  constructor(private readonly maxSize: number = 1000) {}

  push(event: T): void {
    if (this.buffer.length >= this.maxSize) {
      this.buffer.shift();
    }
    this.buffer.push(event);
  }

  drain(): T[] {
    return this.buffer.splice(0);
  }

  get size(): number {
    return this.buffer.length;
  }

  get isEmpty(): boolean {
    return this.buffer.length === 0;
  }
}
