/**
 * Three-state circuit breaker: closed -> open -> half-open -> closed.
 *
 * Prevents cascading failures when an external service (e.g., Claude API)
 * is unavailable. After N consecutive failures the circuit opens, routing
 * calls to a fallback. After a reset timeout the circuit enters half-open
 * state and allows a single probe call through.
 */

export interface CircuitBreakerConfig {
  /** Number of consecutive failures before opening (default 3) */
  failureThreshold: number;
  /** Milliseconds to wait in open state before probing (default 60000) */
  resetTimeoutMs: number;
}

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreaker {
  execute<T>(fn: () => Promise<T>, fallback: () => T): Promise<T>;
  getState(): CircuitState;
  getFailureCount(): number;
}

const DEFAULTS: CircuitBreakerConfig = {
  failureThreshold: 3,
  resetTimeoutMs: 60_000,
};

export function createCircuitBreaker(
  config?: Partial<CircuitBreakerConfig>,
): CircuitBreaker {
  const cfg: CircuitBreakerConfig = { ...DEFAULTS, ...config };

  let state: CircuitState = 'closed';
  let failures = 0;
  let lastFailureTime = 0;

  async function execute<T>(
    fn: () => Promise<T>,
    fallback: () => T,
  ): Promise<T> {
    // In open state, check if reset timeout has elapsed
    if (state === 'open') {
      if (Date.now() - lastFailureTime > cfg.resetTimeoutMs) {
        state = 'half-open';
      } else {
        return fallback();
      }
    }

    try {
      const result = await fn();
      // Successful call in half-open transitions to closed
      if (state === 'half-open') {
        state = 'closed';
        failures = 0;
      }
      return result;
    } catch {
      failures++;
      lastFailureTime = Date.now();

      if (state === 'half-open') {
        // Failed probe -> back to open
        state = 'open';
      } else if (failures >= cfg.failureThreshold) {
        state = 'open';
      }

      return fallback();
    }
  }

  return {
    execute,
    getState: () => state,
    getFailureCount: () => failures,
  };
}
