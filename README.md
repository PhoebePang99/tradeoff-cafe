# Tradeoff Café

A locally runnable scenario simulator for Australian small-business café owners.
Adjust **prices, staffing, opening hours and preparation levels**, run seeded
multi-run simulations of one representative trading week, and compare a proposed
scenario against your **baseline** (current operation) with charts, a visual
trading-week board and plain-English trade-offs.

> Tradeoff Café is decision support for exploring trade-offs. It is **not**
> payroll, tax, legal or financial advice. Every Australian wage, penalty,
> superannuation and GST figure it uses is a transparent assumption with an
> effective date — see [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md).

**Live:** https://tradeoff-cafe.vercel.app (no sign-in; the sample café loads on first visit).
**Source:** https://github.com/PhoebePang99/tradeoff-cafe

## Quick start

Requirements: Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

Open the URL Next.js prints (normally http://localhost:3000). The sample café,
**Wicks Lane Coffee** in Marrickville NSW, loads automatically with its baseline
week already simulated. No accounts, no database, no API keys. Scenarios you
save live in your browser's local storage; "Reset everything to the sample café"
in the scenario library clears them.

### Scripts

| Command             | What it does                                            |
|---------------------|---------------------------------------------------------|
| `npm run dev`       | Start the development server                            |
| `npm run build`     | Production build                                        |
| `npm start`         | Serve the production build                              |
| `npm test`          | Run the model, engine, operations, store and format tests |
| `npm run typecheck` | TypeScript strict check                                 |
| `npm run lint`      | ESLint                                                  |

## Using the simulator

1. **Adjust the levers** (left column): prices per product group, trading hours
   per day type, the roster per day type × daypart × role, and preparation levels.
   Every lever shows the baseline value and a reset. Padlocks mark levers the
   owner has taken off the table; the sample locks Saturday hours to show how a
   locked lever refuses a change with a reason.
2. **Watch the week** (right column): headline numbers with deltas against the
   baseline, a plain-English summary, run controls (runs and seed; the same seed
   reproduces the same week), the **week on the floor** board showing demand,
   queue, staffing and waste for every day type and daypart, the owner's
   non-negotiables, and comparison charts and a metric table. **“Show the
   working”** opens the line-by-line calculation behind the profit — every
   multiplication, subtotal and subtraction, with the dated assumption each step
   rests on.
3. **Save and compare**: save the draft as a named scenario, load scenarios back
   into the draft, add them to the comparison, rename or delete them, or promote
   one to be the new baseline (with an inline confirmation).

Developer routes: `/ui-kit` shows every design primitive in every state and
`/preview/<area>` renders each interface area on its own. They are not part of
the owner's journey.

## How it is built

The project was built in four verified stages. The binding contract is
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

1. **Typed data model** — `src/lib/model`: day types, dayparts, product groups,
   staff roles, the dated Australian assumptions registry, the sample café,
   parameter bounds, locks and constraints.
2. **Simulation engine** — `src/lib/engine`: framework-independent functions
   with a seeded random generator, a minute-step queue per (day type, daypart)
   cell with balking, preparation and waste rules, award-based labour costing
   with penalties, casual loading, superannuation and on-costs, overheads and
   operating profit. Multi-run simulations report the mean and the p10–p90
   band and are reproducible for a given seed.
3. **Interface** — `src/components`: lever editors, the trading-week board,
   headline metrics, comparison charts and tables, trade-off sentences, the
   scenario library, an activity ledger and the assumptions sheet.
4. **Shared state** — `src/store`: one Zustand store. Every panel reads the same
   simulation result; saving, selecting, changing or comparing a scenario
   updates the whole interface, and the draft re-simulates automatically.

## WebMCP tools

Six tools are registered on the page with the imperative WebMCP API
(`document.modelContext.registerTool`), and the same six are always installed as
`window.tradeoffCafe` so they can be inspected and run in any browser. Full
catalogue, schemas, error codes, Chrome and ChatGPT setup and ten example
prompts: **[docs/WEBMCP.md](docs/WEBMCP.md)**.

`get_cafe_context` · `set_parameters` · `run_simulation` · `read_metrics` ·
`save_scenario` · `compare_scenarios`

The human/agent split, in five lines:

- **The owner** supplies the café, sets the non-negotiables and locks what is not
  up for negotiation.
- **The agent** turns a sentence into structured parameter changes, runs dozens
  of weeks and reads the refusals rather than guessing.
- **The application** owns the simulation, the Australian assumptions and the
  constraints; nothing is computed inside a tool.
- **Every tool call goes through the same store action as the button**, so it
  moves the levers, the numbers and the charts the owner is watching, and lands
  in the visible activity ledger tagged `Tool`.
- **The baseline is the owner's alone**: an agent can only *request* a promotion,
  which waits above the headline numbers for Approve or Decline.

Click the **Agent tools** chip in the top bar (or open `/?tools=open`) to read
each tool's schema and invoke it by hand.

## Modelling assumptions

Dated Australian values (Restaurant Industry Award 2020 rates, penalty
multipliers, casual loading, superannuation guarantee, GST) are in
[docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md) and `src/lib/model/assumptions.ts`.
Every modelling choice that cannot be supported directly by café data is
recorded with its reason and effect in [docs/DECISIONS.md](docs/DECISIONS.md).

## Licence

MIT — see [LICENSE](LICENSE).
