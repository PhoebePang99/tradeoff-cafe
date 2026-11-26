# tradeoff. Café operations

A digital twin of a Surry Hills café, for trying a business decision before
making it for real. Change the roster, prices, opening hours or seating and see
what it does to revenue, operating profit, customers served and wait times,
next to a baseline.

The café itself is a 3D model you can rotate, zoom and pan. Staff and customers
move through it as an agent-based simulation plays out one trading day. Click
the espresso machine, register, pastry case, kitchen, a table, the front sign
or the street to change the settings that belong to it.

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
| `npm test` | 24 checks: calibration against the Surry Hills data, the ledger adding up, and each condition moving the numbers the right way |
| `npm run sim:week` | Runs a week and a handful of scenarios with no rendering and prints the results |
| `npm run sim:compare -- /path/to/tradeoff-cafe` | Runs the original Tradeoff Cafe engine and this one side by side |
| `npm run build:artifact` | Bundles the whole simulator into one HTML file, `dist/tradeoff-cafe-live.html` |

## As an artifact or plugin

`npm run build:artifact` produces a single self-contained HTML file (about
1.6 MB, most of it three.js) with no server and no Next.js. Open it in a browser, publish it as an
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

## Planning with scenarios

- The four numbers across the top are the **full-day forecast** for the current
  plan. As soon as a setting differs from the baseline, each shows the change.
- **Compare** runs the day and the whole week and lays the plan next to the
  baseline: revenue, operating profit, margin, customers, walk-aways, wait
  time, wages and paid hours, plus a ledger and what changed.
- **Save as a scenario** keeps a plan as another column to compare. **Make this
  the baseline** moves the reference point. Both are kept in the browser.
- Who arrives, when, and what they want is drawn from its own random stream,
  separate from how long service takes. Every plan therefore faces the same
  crowd, so a difference is the decision and not luck.
- Changing a setting replays the same moment of the day under the new plan.
  Drag the timeline to move through the day.

## What you can change

- Your plan: opening and closing times, the roster by part of day, whether the
  owner works the register or machine, menu prices, table count, espresso
  machine size and the pastry order
- Assumptions: the day of the week, weather, street conditions (event,
  roadworks, a new rival), foot traffic, rent and bills

## How it is put together

| Path | What it is |
| --- | --- |
| `src/sim/data.ts` | Calibration data, defaults and sources |
| `src/sim/layout.ts` | Floor plan and pathfinding |
| `src/sim/engine.ts` | The simulation: `new CafeSim(config)`, `step(dt)`, `finance(sim)` |
| `src/sim/insights.ts` | End-of-day summary and plain-English findings |
| `src/sim/scenario.ts` | Run a plan headlessly, total it, and describe how two plans differ |
| `src/scene/` | The 3D café: three.js through React Three Fiber. Procedural geometry and canvas-painted materials, so there are no model or image files |
| `src/components/` | React interface: settings, insights, scenario comparison |

Everything under `src/sim` is framework-free TypeScript, and the scene and
components use no Next.js APIs. The only Next-specific code is font loading in
`src/app/layout.tsx`. That keeps the door open to bundling the simulator as a
single-file artifact or a plugin for Claude or another tool.

The scene only reads the simulation. The replay advances it in whole seconds,
the same way the forecast does, so a day watched to the end lands on the
forecast figures exactly.

## Where the numbers come from

The in-app "Where the numbers come from" sheet (the info button, top right) lists each source. In short:
Surry Hills cafe-for-sale listings for weekly takings, coffee volume and rent;
ATO small business benchmarks for the cost bands; the Restaurant Industry Award
for wages; and modelling assumptions from the original project for service
speeds and customer behaviour. Listings are seller-reported and benchmarks are
averages, so treat the output as a way to explore trade-offs, not as financial
advice.
