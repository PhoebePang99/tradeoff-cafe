# WebMCP tools

Tradeoff Café registers **six WebMCP tools** on the page. They are not a second
implementation of anything: each one validates its input, calls the *same store
action* the buttons call, and shapes the answer for a reader who cannot see the
screen. A tool call and a click are the same code path, land in the same shared
state, and appear in the same visible activity ledger.

- Tool definitions: `src/lib/webmcp/tools.ts`
- Input validator: `src/lib/webmcp/validate.ts`
- Registration and the in-page fallback registry: `src/lib/webmcp/register.ts`
- In-page bench: `src/components/webmcp/AgentToolsPanel.tsx`

## Who does what

| | Contribution |
|---|---|
| **The owner** | Supplies the café, sets the non-negotiables, locks what is not up for negotiation, and approves or declines the one change an agent may not make alone. |
| **The agent** | Turns a sentence — "keep Saturday lunch under four minutes without losing money" — into structured parameter changes, runs dozens of weeks, reads the failures and revises. |
| **The application** | Owns the simulation, the Australian assumptions, the constraints, the visualisation and the scenario history. Nothing is computed inside a tool. |
| **WebMCP** | Lets the agent operate that model directly instead of reading numbers off charts and clicking a hundred steppers. |

## Tool catalogue

| Tool | Kind | Purpose |
|---|---|---|
| `get_cafe_context` | read-only | Orientation in one call: café, levers with draft and baseline values, bounds, locks with reasons, non-negotiables, daypart windows, saved scenarios, run settings, pending approvals. |
| `set_parameters` | write | Change prices, hours, roster or prep on the **working draft**. |
| `run_simulation` | write | Run 1–200 seeded weeks and return the headline result. |
| `read_metrics` | read-only | Structured metrics at `summary`, `cells`, `working` or `full` detail. |
| `save_scenario` | write | Keep a named candidate; optionally *request* promotion to baseline. |
| `compare_scenarios` | read-only | Deltas, trade-offs, violations and a recommendation for 2–6 scenarios. |

Read-only tools carry `annotations.readOnlyHint: true`. `compare_scenarios` also
carries `untrustedContentHint: true`, because scenario names and notes are text
the café owner wrote.

### `get_cafe_context` — read-only

**Input** — none (`{}`; any property is refused).

**Result** — `cafe`, `howToWorkHere` (a paragraph on the working loop),
`levers` (every lever as `[draft, baseline]`), `bounds` (min/max/step/unit per
lever kind, straight off `PARAMETER_BOUNDS`), `locked` (`{ path, reason }`),
`ownerConstraints`, `daypartWindows`, `savedScenarios`,
`savedScenariosTruncated`, `draft`, `runConfig`, `pendingApprovals`. Under
4.6 KB of JSON, deliberately.

`savedScenarios` is the baseline plus the **20 most recent** saved candidates,
newest last, and `savedScenariosTruncated` counts the older ones left out (0
when nothing was). The library itself keeps every candidate — this is the one
call an agent is told to make first and make often, so it stays a bounded
payload rather than growing with everything ever saved. An id that has aged out
still works everywhere else; `compare_scenarios` and `read_metrics` do not care
whether an id appeared here.

**Errors** — `INVALID_INPUT` only.

### `set_parameters` — write

**Input** — `{ patch }`, a partial copy of the parameter tree:

```jsonc
{
  "patch": {
    "prices":  { "coffee": 5.8, "otherDrinks": 7.2, "food": 14.5 },
    "hours":   { "saturday": { "open": true, "openAt": 7.5, "closeAt": 15 } },
    "roster":  { "saturday": { "lunch": { "barista": 3, "frontOfHouse": 2, "kitchen": 1 } } },
    "prep":    { "food": 1.1 }
  }
}
```

Units: prices AUD **incl. GST** (coffee and other drinks in 10c steps, food in
50c); `openAt`/`closeAt` decimal hours in **15-minute** steps (7.25 = 07:15);
roster **whole people** on shift for the whole daypart; prep a **multiplier of
forecast demand** (1.2 = prepare 20% more than forecast).

**Result** — `{ ok, scenarioId: "draft", applied[], rejected[], draft, dirty,
warnings?, next }`. Each rejection is `{ path, code, reason, requested?,
current? }`.

**Errors** — `INVALID_INPUT` for a malformed patch (unknown path, wrong type, no
patch at all): nothing is applied. A locked path or an out-of-range number is
**not** a failed call: the rest of the patch lands and the offending leaf comes
back in `rejected` with `LOCKED_PARAMETER` or `OUT_OF_BOUNDS` and the value still
in force. This is the tool that teaches most, so read `rejected` before retrying.

This tool edits the working draft **only**. It never writes to a saved scenario
and never to the baseline.

### `run_simulation` — write

**Input** — `{ scenarioId?, runs?: 1–200 integer, seed?: integer }`. Defaults:
the draft, and the owner's configured run count and seed.

**Result** — `{ ok, scenarioId, name, runs, seed, computedAt, summary,
likelyRange, violations[], warnings[], next }`. `summary` is the nine headline
metrics, each as `{ label, unit, value, betterWhen }`. `likelyRange` is the
p10–p90 band for weekly operating profit.

**Errors** — `INVALID_INPUT` (runs outside 1–200, non-integer runs or seed),
`NOT_FOUND` (unknown `scenarioId`, which comes back with the ids that exist).

### `read_metrics` — read-only

**Input** — `{ scenarioId?, detail?: "summary" | "cells" | "working" | "full" }`.

**Result** — always the headline `summary` and `violations`; then

- `cells` adds `meanCells`: the nine (day type × daypart) cells with
  `hoursOpen`, `arrivals`, `served`, `lost`, `avgWaitMinutes`, `utilisation` by
  role and `itemsSold` / `itemsWasted` by group. The 15-minute `queueSeries` is
  omitted — it exists for the drawing, not for reasoning.
- `working` adds the profit and loss line by line, every rate and subtotal shown.
- `full` adds everything else except `perRun` and the queue trace; `omitted`
  says so explicitly.

Every level also carries `next` — `set_parameters` to try a change,
`save_scenario` to keep the week, `compare_scenarios` to weigh it — so an agent
that lands on the numbers is told what it can do with them.

Runs the simulation first if the scenario's parameters have moved since its last
run, so the numbers are never stale.

**Errors** — `INVALID_INPUT` (unknown detail level), `NOT_FOUND`.

### `save_scenario` — write

**Input** — `{ name (1–60), notes?, fromScenarioId?, overwriteId?,
setAsBaseline? }`.

**Result** — `{ ok, scenario: { id, name }, replacedId?,
keptPreviousBaselineId?, warnings?, next }`, plus `baselineChange` when
`setAsBaseline` was asked for (see below).

`overwriteId` names a *saved candidate*. `"baseline"` is refused: the baseline is
not a candidate to be rewritten in place, and `setAsBaseline` — an owner
approval — is the only route to it. The operation refuses a `"tool"`-sourced
save that targets the baseline by any spelling, so the tool layer is not the
only thing holding the line.

`overwriteId` and `setAsBaseline` may be sent together: the candidate is updated
in place and the promotion is queued for the owner, exactly as it would be
without the overwrite. What the owner then approves is the week pinned on the
request at the moment of asking.

**Errors** — `INVALID_INPUT` (missing or over-long name), `NOT_FOUND` (unknown
`fromScenarioId` / `overwriteId`), `CONFLICT` (naming `"baseline"` as
`overwriteId`).

### `compare_scenarios` — read-only

**Input** — `{ scenarioIds: string[] (2–6, each once), against? }`. Ids may
include `"draft"` and `"baseline"`.

**Result** — `{ ok, runs, seed, reference, candidates[], recommendation, next }`.
Each candidate carries `satisfiesConstraints`, the headline `summary`, `deltas`
(`{ metric, label, unit, reference, candidate, delta, deltaPercent, direction }`),
`tradeoffs` (plain-English sentences) and `violations`.

**Errors** — `INVALID_INPUT` (fewer than 2 or more than 6 ids, a repeated id, an
unknown metric key), `NOT_FOUND` (an id or a reference that does not exist).

### Error codes

`INVALID_INPUT`, `LOCKED_PARAMETER`, `OUT_OF_BOUNDS`, `NOT_FOUND`,
`CONSTRAINT_VIOLATION`, `CONFLICT`, `INTERNAL`.

Every tool returns `{ ok: false, error: { code, message, details? } }` rather
than throwing. A rejected `execute` promise reaches the agent as `null`, which
teaches it nothing, so no tool is ever allowed to throw — including when a store
action does. `INTERNAL` is the only code the operations cannot produce; it means
the tool layer itself failed.

## The approval rule

An agent may change every lever, run any number of weeks, and save as many
candidates as it likes. It may **not** change the baseline.

The baseline is the week every other number on the page is measured against, so
`save_scenario` with `setAsBaseline: true`:

1. saves the candidate immediately, and
2. **queues** the promotion as a pending approval,

returning

```json
{
  "baselineChange": {
    "status": "awaiting_owner_approval",
    "approvalId": "sc_…",
    "howToCheck": "call get_cafe_context; pendingApprovals lists it until the owner approves or declines"
  }
}
```

A dashed card appears above the headline numbers — *"An agent asks to make 'X'
your baseline"* — with **Approve** and **Decline**. Approving runs the promotion
through the ordinary `saveScenario` path with source `"ui"` and writes an
`approve_request` line into the ledger: it is the owner's decision, recorded as
theirs. Nothing about the baseline moves until then.

At most **three** requests wait at once. A fourth retires the oldest unanswered
one and writes a line into the visible ledger naming what it retired: the one
human gate in the product is not a surface an agent may flood, and a request
that quietly vanished would be worse than one that was declined.

Pending approvals are **not persisted**. Reloading the page clears them, which
is the right default for a request nobody answered.

## How to enable and test it

### Chrome 149+

1. Open `chrome://flags/#enable-webmcp-testing`, set it to **Enabled**, relaunch.
2. Open the app (WebMCP needs a secure context: `https://…` or `localhost`).
3. The chip in the top bar reads **"Agent tools · 6 ready"**.
4. Install Google's **Model Context Tool Inspector** extension to list and invoke
   the tools by hand.

Or from DevTools, on the page:

```js
// What the page offers
const tools = await document.modelContext.getTools();
console.table(tools.map(t => ({ name: t.name, readOnly: t.annotations?.readOnlyHint === true })));

// Call one, exactly as an agent would
const raise = tools.find(t => t.name === "set_parameters");
JSON.parse(await document.modelContext.executeTool(raise, JSON.stringify({
  patch: { prices: { coffee: 5.8 }, roster: { saturday: { lunch: { barista: 3 } } } }
})));
```

### ChatGPT's in-app browser

Open the deployed URL in the ChatGPT desktop app's built-in browser and choose
**Site tools** in the address bar; **Available site tools** lists all six with
their read/write split. Then just ask — "raise coffee 20c and tell me what it
costs me in customers". Use GPT-5.6 Sol or Terra; site tools are disabled on
Luna. The imperative API is what is supported there, which is what this app uses.

### Any other browser — the in-page bench

The tools are **always** installed on the page as `window.tradeoffCafe`, whether
or not the browser has WebMCP, so nothing about this feature depends on one
browser build with one flag.

- Click the **Agent tools** chip in the top bar, or open
  `/?tools=open` — a deep link that opens the panel on load.
- The chip row marks the split before anything is invoked: a filled chip changes
  the café, an outlined chip is read-only. Each tool then shows its kind, its
  description and its full input schema, with an example input, a JSON textarea
  and **Invoke**.
- Each transcript row carries the call duration, which registry carried it, the
  input that was sent (collapsed behind **Show input**) and the result,
  pretty-printed.
- **Run the sample journey** fires all six in order, 900 ms apart, so the levers,
  headline numbers, week board, library, comparison and ledger can be watched
  moving on every call.

From the console:

```js
window.tradeoffCafe.tools.list().map(t => `${t.kind} ${t.name}`);
await window.tradeoffCafe.tools.call("get_cafe_context");
await window.tradeoffCafe.tools.call("compare_scenarios", { scenarioIds: ["draft", "baseline"] });
```

`call()` goes through the identical `execute` — identical validation, identical
results — so the panel is evidence about the real tools and not a demo mode.

## Ten prompts that exercise several tools at once

1. "Keep Saturday lunch wait under 4 minutes without losing profit versus today."
2. "Is closing Sunday worth it? Show me what I gain and what I give up."
3. "Find the cheapest roster that still meets my non-negotiables."
4. "Raise coffee 20c and food $1 — what do I lose?"
5. "My afternoons feel dead. Cut staff where nobody is waiting and tell me what it saves."
6. "Try three different Saturday rosters and recommend one. Save the winner."
7. "How much of my waste is food, and what happens to profit if I prep 20% less?"
8. "What is the most I can charge for coffee before I start losing customers?"
9. "Open an hour earlier on weekdays — does the extra labour pay for itself?"
10. "Compare my last three saved scenarios against today and tell me which one breaks a rule."

Each of those is several calls: `get_cafe_context` to see the bounds and the
locks, one or more `set_parameters` / `run_simulation` loops, `save_scenario` for
the candidates worth keeping, and `compare_scenarios` for the answer — with every
step visible on the owner's screen as it happens.

## Safety and scope

- Locked levers are refused with a reason. The owner's locks are not negotiable
  by a tool.
- The one consequential action — changing the baseline — requires an explicit
  human confirmation in the page. There is no `window.confirm` anywhere.
- Nothing leaves the browser. No server, no account, no analytics; scenarios live
  in `localStorage` under `tradeoff-cafe:v1`.
- WebMCP is not treated as a security boundary. Every bound and every rule is
  enforced inside the application's own operations, which the buttons use too.
- The product is decision support. It is not payroll, tax, legal or financial
  advice, and every Australian value it uses is a dated, visible assumption.
