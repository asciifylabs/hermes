import { describe, it, expect } from 'vitest';
import { EventBuffer } from '../event-buffer.js';

describe('EventBuffer', () => {
  it('starts empty', () => {
    const buf = new EventBuffer<string>();
    expect(buf.size).toBe(0);
    expect(buf.isEmpty).toBe(true);
  });

  it('push adds items and tracks size', () => {
    const buf = new EventBuffer<number>();
    buf.push(1);
    buf.push(2);
    expect(buf.size).toBe(2);
    expect(buf.isEmpty).toBe(false);
  });

  it('drain returns all items and empties buffer', () => {
    const buf = new EventBuffer<string>();
    buf.push('a');
    buf.push('b');
    buf.push('c');

    const items = buf.drain();
    expect(items).toEqual(['a', 'b', 'c']);
    expect(buf.size).toBe(0);
    expect(buf.isEmpty).toBe(true);
  });

  it('drops oldest when exceeding maxSize', () => {
    const buf = new EventBuffer<number>(3);
    buf.push(1);
    buf.push(2);
    buf.push(3);
    buf.push(4); // should drop 1

    expect(buf.size).toBe(3);
    const items = buf.drain();
    expect(items).toEqual([2, 3, 4]);
  });

  it('drain can be called multiple times', () => {
    const buf = new EventBuffer<number>();
    buf.push(1);
    buf.drain();

    buf.push(2);
    buf.push(3);
    const items = buf.drain();
    expect(items).toEqual([2, 3]);
  });

  it('defaults maxSize to 1000', () => {
    const buf = new EventBuffer<number>();
    for (let i = 0; i < 1005; i++) {
      buf.push(i);
    }
    expect(buf.size).toBe(1000);
    const items = buf.drain();
    expect(items[0]).toBe(5); // oldest 5 were dropped
  });
});
