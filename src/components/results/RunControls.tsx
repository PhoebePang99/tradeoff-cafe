"use client";

/**
 * The run bar: how many seeded weeks were simulated, from which seed, how long
 * it took, and the two dials that change it.
 *
 * Changing either dial invalidates every stored result on purpose — comparing a
 * 20-run scenario against a 5-run one is not a comparison — so both handlers
 * re-read the baseline and the proposed scenario in the same event, and React
 * batches all of it into one paint.
 */

import { Button, Card, NumberField } from "@/components/ui";
import { formatCount } from "@/lib/format";
import { PARAMETER_BOUNDS } from "@/lib/model";
import { BASELINE_ID, DEFAULT_RUN_CONFIG } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useComparisonPair } from "@/store/selectors";

/** Seeds the owner picks by hand stay small and memorable. */
const SEED_BOUNDS = { min: 0, max: 999_999, step: 1 };

export interface RunControlsProps {
  className?: string;
}

/** Wall-clock of the last run started from this bar. */
function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return ms < 100 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function RunControls({ className = "" }: RunControlsProps) {
  const hydrated = useHydrated();
  const running = useAppStore((state) => state.status === "running");
  const runConfig = useAppStore((state) => state.runConfig);
  const setRunConfig = useAppStore((state) => state.setRunConfig);
  const runSimulation = useAppStore((state) => state.runSimulation);
  const readMetrics = useAppStore((state) => state.readMetrics);
  const { proposed, proposedScenarioId } = useComparisonPair();

  const runs = proposed?.runs ?? runConfig.runs;
  const seed = proposed?.seed ?? runConfig.seed;
  // The engine times its own runs and reports them on the result, so the figure
  // is there on first paint rather than only after the owner presses a button.
  const elapsedMs = proposed?.durationMs ?? null;

  /** Re-reads both sides of the comparison so no panel is left holding a gap. */
  const refresh = () => {
    readMetrics({ scenarioId: BASELINE_ID });
    readMetrics({ scenarioId: proposedScenarioId });
  };

  const changeRunConfig = (patch: { runs?: number; seed?: number }) => {
    setRunConfig(patch);
    refresh();
  };

  /** A fresh seed is a different plausible week, not a different café. */
  const runAgain = () => {
    setRunConfig({ seed: Math.floor(Math.random() * (SEED_BOUNDS.max + 1)) });
    readMetrics({ scenarioId: BASELINE_ID });
    runSimulation({ scenarioId: proposedScenarioId });
  };

  return (
    <Card
      className={className}
      padding="sm"
      as="section"
      aria-label="Simulation run settings"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={running ? "animate-pulse" : undefined}
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "var(--radius-pill)",
                  border: "1.5px solid var(--ink)",
                  background: running ? "var(--marigold)" : "transparent",
                }}
              />
              <p className="caption" style={{ margin: 0 }} role="status" aria-live="polite">
                {running ? "Simulating…" : "Results up to date"}
              </p>
            </div>

            <p className="text-[15px] leading-snug" style={{ margin: 0 }}>
              {hydrated ? (
                <>
                  <span>Simulated </span>
                  <span className="num">{formatCount(runs)}</span>
                  <span>{` week${runs === 1 ? "" : "s"} · seed `}</span>
                  <span className="num">{formatCount(seed)}</span>
                  {elapsedMs === null ? null : (
                    <>
                      <span> · </span>
                      <span className="num">{formatElapsed(elapsedMs)}</span>
                    </>
                  )}
                </>
              ) : (
                <span className="text-char">Loading your café…</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <NumberField
              className="w-[168px]"
              label="Weeks to run"
              value={runConfig.runs}
              onChange={(next) => changeRunConfig({ runs: next })}
              min={PARAMETER_BOUNDS.runs.min}
              max={PARAMETER_BOUNDS.runs.max}
              step={PARAMETER_BOUNDS.runs.step}
              decimals={0}
              disabled={!hydrated}
              baselineValue={DEFAULT_RUN_CONFIG.runs}
              baselineHint={`default ${DEFAULT_RUN_CONFIG.runs}, max ${PARAMETER_BOUNDS.runs.max}`}
              onReset={() => changeRunConfig({ runs: DEFAULT_RUN_CONFIG.runs })}
            />

            <NumberField
              className="w-[168px]"
              label="Seed"
              value={runConfig.seed}
              onChange={(next) => changeRunConfig({ seed: next })}
              min={SEED_BOUNDS.min}
              max={SEED_BOUNDS.max}
              step={SEED_BOUNDS.step}
              decimals={0}
              disabled={!hydrated}
              baselineValue={DEFAULT_RUN_CONFIG.seed}
              baselineHint={`default ${DEFAULT_RUN_CONFIG.seed}`}
              onReset={() => changeRunConfig({ seed: DEFAULT_RUN_CONFIG.seed })}
            />

            <Button
              variant="secondary"
              size="md"
              onClick={runAgain}
              disabled={!hydrated}
              loading={running}
              icon={<span>↻</span>}
            >
              Run again
            </Button>
          </div>
        </div>

        <p
          className="max-w-[74ch] text-[13px] leading-relaxed text-char"
          style={{ margin: 0, borderTop: "1px solid var(--oat)", paddingTop: 12 }}
        >
          Every figure on this page is the mean of {formatCount(runs)} simulated week
          {runs === 1 ? "" : "s"}, each one a slightly different roll of the same café. The same
          seed always reproduces the same weeks, so two scenarios run on one seed are compared
          fairly. “Run again” picks a new seed — if the answer changes a lot, the difference you
          were looking at was weather, not strategy.
        </p>
      </div>
    </Card>
  );
}
