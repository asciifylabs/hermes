/**
 * Baseline profile representing learned normal behavior for a device/metric/time slot.
 */
export interface BaselineProfile {
  device_mac: string;
  metric: string;
  hour_of_week: number; // 0-167 (day_of_week * 24 + hour)
  avg_value: number;
  stddev: number;
  sample_count: number;
}

/**
 * Configuration for baseline computation and observation mode.
 */
export interface BaselineConfig {
  /** Minimum samples required before baselines are considered reliable. Default: 168 (one full week). */
  min_sample_count: number;
  /** Days to observe before enabling recommendations. Default: 7. */
  observation_period_days: number;
}

export const DEFAULT_BASELINE_CONFIG: BaselineConfig = {
  min_sample_count: 168,
  observation_period_days: 7,
};

/**
 * Intermediate data used during baseline upsert.
 */
export interface BaselineUpdate {
  device_mac: string;
  metric: string;
  hour_of_week: number;
  avg_value: number;
  stddev: number;
  sample_count: number;
}
