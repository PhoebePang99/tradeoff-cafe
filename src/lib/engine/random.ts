/**
 * Seeded pseudo-randomness for the simulation.
 *
 * `Math.random` is never used anywhere in the engine: a scenario has to be
 * reproducible, and an owner comparing two scenarios must be able to trust that
 * a difference in the result came from the change they made rather than from a
 * different roll of the dice.
 *
 * The generator is mulberry32 — 32 bits of state, a single multiply-xorshift
 * round, statistically good enough for queueing noise and small enough to be
 * obviously deterministic.
 */

/** Draws from one deterministic stream. Every method advances the state. */
export interface Rng {
  /** The seed this stream was created from, for reporting and debugging. */
  readonly seed: number;
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform in [min, max). */
  uniform(min: number, max: number): number;
  /** Gaussian via Box–Muller. */
  normal(mean: number, sd: number): number;
  /** `exp(normal(mu, sigma))` — mu and sigma are of the *underlying* normal. */
  lognormal(mu: number, sigma: number): number;
  /** Non-negative integer count of events in one unit of time. */
  poisson(lambda: number): number;
}

/**
 * Above this mean the Knuth product method needs too many multiplications and
 * `exp(-lambda)` starts to underflow, so we switch to a rounded normal — the
 * relative error of the approximation is already under a percent by here.
 */
const POISSON_NORMAL_THRESHOLD = 50;

/** `Math.log(0)` is `-Infinity`; Box–Muller must never see a hard zero. */
const SMALLEST_POSITIVE = 2.220446049250313e-16;

function mulberry32(seedState: number): () => number {
  let state = seedState | 0;
  return function nextUnit(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: number): Rng {
  const safeSeed = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  const nextUnit = mulberry32(safeSeed);

  const rng: Rng = {
    seed: safeSeed,

    next: nextUnit,

    uniform(min: number, max: number): number {
      return min + (max - min) * nextUnit();
    },

    normal(mean: number, sd: number): number {
      // Only the cosine branch of Box–Muller is used. Keeping the sine branch
      // would need cached state, and a cache makes the stream's position depend
      // on how many normals a *previous* caller happened to draw.
      const u1 = Math.max(nextUnit(), SMALLEST_POSITIVE);
      const u2 = nextUnit();
      const magnitude = Math.sqrt(-2 * Math.log(u1));
      return mean + sd * magnitude * Math.cos(2 * Math.PI * u2);
    },

    lognormal(mu: number, sigma: number): number {
      return Math.exp(rng.normal(mu, sigma));
    },

    poisson(lambda: number): number {
      if (!Number.isFinite(lambda) || lambda <= 0) return 0;

      if (lambda < POISSON_NORMAL_THRESHOLD) {
        // Knuth: multiply uniforms until the product falls below exp(-lambda).
        const limit = Math.exp(-lambda);
        let count = 0;
        let product = nextUnit();
        while (product > limit) {
          count += 1;
          product *= nextUnit();
        }
        return count;
      }

      const approximate = rng.normal(lambda, Math.sqrt(lambda));
      return Math.max(0, Math.round(approximate));
    },
  };

  return rng;
}

/**
 * A stable child seed for a named sub-stream (FNV-1a over the label).
 *
 * Every cell draws its arrivals from its own stream, so adding a barista — which
 * changes how many random numbers the service loop consumes — cannot shift the
 * arrivals of a later cell. Without this, "staff up" and "prices up" comparisons
 * would be contaminated by re-aligned random streams.
 */
export function deriveSeed(seed: number, ...parts: readonly (string | number)[]): number {
  const base = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  let hash = (2166136261 ^ base) >>> 0;
  const label = parts.join(":");
  for (let i = 0; i < label.length; i += 1) {
    hash ^= label.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Convenience: a stream identified by a seed plus a label. */
export function createSubRng(seed: number, ...parts: readonly (string | number)[]): Rng {
  return createRng(deriveSeed(seed, ...parts));
}

/**
 * Parameters of a lognormal whose **mean is exactly 1** for a given coefficient
 * of variation, so multiplying demand by it changes the day-to-day spread
 * without quietly changing the average week.
 */
export function unitLognormalParameters(cv: number): { mu: number; sigma: number } {
  const safeCv = Number.isFinite(cv) && cv > 0 ? cv : 0;
  const sigma = Math.sqrt(Math.log(1 + safeCv * safeCv));
  return { mu: -(sigma * sigma) / 2, sigma };
}

/** A mean-1 multiplier with the given coefficient of variation. */
export function unitLognormal(rng: Rng, cv: number): number {
  const { mu, sigma } = unitLognormalParameters(cv);
  if (sigma === 0) return 1;
  return rng.lognormal(mu, sigma);
}
