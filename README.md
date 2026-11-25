# Tradeoff Cafe Live

A visual, agent-based simulation of a Surry Hills cafe. Watch one trading day
play out on an isometric floor plan: staff arrive, customers queue, order, wait,
sit, and leave, and the numbers an owner cares about update as it happens.

It is the visual companion to
[tradeoff-cafe](https://github.com/PhoebePang99/tradeoff-cafe) and reuses that
project's award rates, service speeds and demand assumptions.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | 19 checks: calibration against the Surry Hills data, the ledger adding up, and each condition moving the numbers the right way |
| `npm run sim:week` | Runs a week and a handful of scenarios with no rendering and prints the results |
| `npm run sim:compare -- /path/to/tradeoff-cafe` | Runs the original Tradeoff Cafe engine and this one side by side |
| `npm run build:artifact` | Bundles the whole simulator into one HTML file, `dist/tradeoff-cafe-live.html` |

## As an artifact or plugin

`npm run build:artifact` produces a single self-contained HTML file (about
325 kB) with no server and no Next.js. Open it in a browser, publish it as an
artifact, or embed it in a plugin. It mounts the same `Simulator` component the
Next.js page renders, from `src/artifact/main.tsx`.

## How it compares with the original engine

The original models a week in aggregate; this one walks every customer across
the floor. They describe different cafes (Marrickville and Surry Hills), so the
dollars differ, but the shape agrees. Averaged over several seeds:

| | Original | This project |
| --- | --- | --- |
| Baseline spend per head | $12.41 | $13.71 |
| Baseline stock / wages share of sales | 34% / 39% | 31% / 37% |
| Coffee price +20%: takings | +3.2% | +3.4% |
| Coffee price +20%: margin | +4.2 pts | +3.8 pts |
| One more morning barista: margin | −5.0 pts | −7.4 pts |
| Close an hour earlier: takings | −6.0% | −2.7% |

Margins are before the owner is paid in both columns. The two disagree most on
closing early, because this cafe's last hour is quieter than Marrickville's.

## What you can change

- The day of the week, opening and closing times
- Weather, street conditions (event, roadworks, a new rival) and foot traffic
- The roster by part of day, and whether the owner works the register or machine
- Menu prices, table count, espresso machine size, pastry order, rent and bills

Most changes apply to the running day. Changing the day or opening time starts
the day again. Who arrives, when, and what they want is drawn from its own
random stream, separate from how long service takes. Re-running a day with a
different roster therefore faces the same crowd, so the difference you see is
the roster and not luck.

## How it is put together

| Path | What it is |
| --- | --- |
| `src/sim/data.ts` | Calibration data, defaults and sources |
| `src/sim/layout.ts` | Floor plan and pathfinding |
| `src/sim/engine.ts` | The simulation: `new CafeSim(config)`, `step(dt)`, `finance(sim)` |
| `src/sim/insights.ts` | End-of-day summary and plain-English findings |
| `src/sim/render.ts` | Isometric canvas renderer |
| `src/components/` | React interface: controls, live metrics, reports |

Everything under `src/sim` is framework-free TypeScript, and the components use
no Next.js APIs. The only Next-specific code is font loading in
`src/app/layout.tsx`. That keeps the door open to bundling the simulator as a
single-file artifact or a plugin for Claude or another tool.

## Where the numbers come from

The in-app "Where the numbers come from" sheet lists each source. In short:
Surry Hills cafe-for-sale listings for weekly takings, coffee volume and rent;
ATO small business benchmarks for the cost bands; the Restaurant Industry Award
for wages; and modelling assumptions from the original project for service
speeds and customer behaviour. Listings are seller-reported and benchmarks are
averages, so treat the output as a way to explore trade-offs, not as financial
advice.
