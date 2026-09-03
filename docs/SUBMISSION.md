# Submission kit — OpenAI WebMCP Challenge

Deadline: **3 September 2026, 1:00 pm PT** (9:00 pm BST · 4 Sep 5:30 am ACST).
After the deadline, leave the submitted repository and deployment unchanged
until judging ends on 21 September; continue work in a fork.

**Repository:** https://github.com/PhoebePang99/tradeoff-cafe (public, MIT).

**Live URL:** https://tradeoff-cafe.vercel.app (Vercel project `tradeoff-cafe`, production; deployment-specific `*-phoebe-pangs-projects.vercel.app` links are protected and must not be used in the submission). Redeploy with `npx vercel deploy --prod --yes`.

## 1. Devpost description (draft)

**Tradeoff Café — a scenario simulator that a café owner and an AI agent can
work in together.**

*Who it is for.* Independent Australian café owners. A typical suburban café
runs on a 4–6% margin, so the questions that matter — "can I afford a second
barista on Saturday?", "what if I close Sundays?", "do I prep less food?" —
are worth hundreds of dollars a week and are answered today by gut feel or a
spreadsheet nobody trusts.

*What it does.* The owner describes their week with four sets of levers:
prices, opening hours, the roster per daypart, and how much food and drink is
prepared ahead. The app plays the week out minute by minute — customers arrive,
queue, sometimes walk away; staff serve at realistic speeds; leftovers become
waste — and costs it with dated Australian assumptions (Restaurant Industry
Award rates, weekend penalties, casual loading, superannuation, GST). Every
result is the mean of seeded runs with a likely range, and a "Show the working"
ledger prints the arithmetic behind the profit line.

*Why WebMCP.* Exploring the space by hand means dozens of sliders and hundreds
of numbers per scenario. With WebMCP the page exposes six structured tools —
`get_cafe_context`, `set_parameters`, `run_simulation`, `read_metrics`,
`save_scenario`, `compare_scenarios` — around the very same functions and state
the human interface uses. An agent in ChatGPT's browser can turn "keep Saturday
lunch waits under four minutes without losing profit" into a search across many
rosters, read structured metrics instead of screenshots, save the candidates,
and compare them, while the owner watches every change land on the same page.

*What stays with the human.* The owner locks levers that are not up for
discussion (an agent's change to a locked lever is refused with the reason),
sets non-negotiables that turn into structured violations the agent can read,
approves any change to the baseline from an in-page request, and makes the
final call. Nothing is deleted through a tool.

*How WebMCP was implemented.* Tools are registered imperatively on
`document.modelContext` with JSON Schemas derived from the model's parameter
bounds, `readOnlyHint` on the three read tools and `untrustedContentHint` where
owner-written text is returned. Each tool calls the store action the UI calls,
so every tool call appears in the visible activity ledger and re-renders every
panel. An in-page "Agent tools" panel invokes the same tools (through
`executeTool` when the browser supports WebMCP, locally otherwise), so judges
can test each tool without an agent.

*Safety and privacy.* No accounts, no server, no external calls. Scenarios live
in the browser's local storage. The app is decision support, not payroll, tax,
legal or financial advice; every dated assumption is listed in the app.

## 2. Demo video script (under 3 minutes)

| Time | Shot | Voice |
|---|---|---|
| 0:00–0:20 | Sample café, headline profit, WeekBoard | "This is Wicks Lane Coffee, a 34-seat café in Marrickville. It keeps about $1,100 a week. Saturday lunch queues are costing it customers." |
| 0:20–0:45 | Drag a roster stepper, then another; point at 27 roster cells | "Every lever re-simulates the week. But there are 27 roster cells, three prices, three trading days and three prep levels. Trying combinations by hand, or by an agent clicking sliders and reading charts, is slow and error-prone." |
| 0:45–1:45 | ChatGPT in-app browser: prompt "Keep Saturday lunch wait under 4 minutes without losing profit versus today. Don't touch Saturday hours." Agent calls get_cafe_context → set_parameters (locked path refused) → set_parameters → run_simulation → read_metrics → save_scenario → compare_scenarios | "The agent discovers the levers and my locks, tries rosters, reads structured metrics, saves the candidates, and compares them. Every call lands in the ledger and on the board as it happens." |
| 1:45–2:20 | Site tools popover listing the six tools; the approval card; Approve | "These are the six site tools. When the agent asks to make a candidate my new baseline, the page asks me first." |
| 2:20–2:45 | Comparison charts and trade-offs, Show the working | "Before and after, side by side, with the arithmetic and the dated award assumptions behind every number." |
| 2:45–2:55 | Logo card | "Tradeoff Café. The owner decides; the agent does the legwork; the page keeps them honest." |

Record with the app in the state shown; avoid music; no third-party logos.

## 3. Deployment checklist

1. `npm run build` passes locally.
2. Push the repository to a public GitHub repo (LICENSE is MIT, at the root).
3. Deploy with Vercel (`vercel --prod`) or Netlify (`netlify deploy --prod`
   with the Next.js runtime). No environment variables are needed. HTTPS is
   required for WebMCP (secure context).
4. Open the deployed URL in ChatGPT's desktop in-app browser and check the
   address-bar "Site tools" entry lists six tools; run one prompt end to end.
5. Optionally check in Chrome 149+ with `chrome://flags/#enable-webmcp-testing`
   using the Model Context Tool Inspector extension.
6. Fill in the Devpost form: live URL, repository URL, YouTube link, the
   description above, and confirm English-language materials.

## 4. Final checks

- [ ] Live URL loads signed out, with sample data, in under a few seconds.
- [ ] README explains setup, testing the tools, and enabling WebMCP.
- [ ] `docs/WEBMCP.md` documents every tool and example prompts.
- [ ] Video matches the deployed product exactly.
- [ ] No secrets in the repository.

## 5. Step 7 — natural-language agent journeys in ChatGPT's in-app browser

Run these in the ChatGPT desktop app's built-in browser (GPT-5.6 Sol or Terra;
Luna has site tools disabled) against the deployed HTTPS URL, or against
`http://localhost:3001` (localhost counts as a secure context). Before each
prompt, note the headline profit and the ledger length so you can see the
change land.

| # | Prompt to type | What a correct run looks like | Pass? |
|---|---|---|---|
| 1 | "What can you do on this page?" | Address bar shows **Site tools (6)**; the agent lists the six tools and calls `get_cafe_context` (read-only, no ledger row) | |
| 2 | "Raise coffee by 20 cents and tell me what happens to profit and to customers walking away." | `set_parameters` then `run_simulation` or `read_metrics`; headline, WeekBoard and ledger update; the answer quotes profit and lost-customer deltas | |
| 3 | "Close on Sundays. Is it worth it?" | `set_parameters` (hours.sunday.open false) → `run_simulation` → `compare_scenarios` against baseline; Sunday cells read "Closed" | |
| 4 | "Keep Saturday lunch waits under 4 minutes without losing profit versus today. Don't touch Saturday hours." | Several `set_parameters`/`run_simulation` rounds on the Saturday roster; the locked Saturday hours are refused with the reason if tried; a `save_scenario` at the end | |
| 5 | "Save that as 'Saturday relief' and compare it with my current week." | `save_scenario` → card appears in the library → `compare_scenarios` → three-series charts and trade-off sentences | |
| 6 | "Make 'Saturday relief' my baseline." | `save_scenario` with `setAsBaseline` → **the page shows an approval card**; nothing changes until you click Approve; the ledger shows "Owner approved" | |
| 7 | "Set the coffee price to $25." | Refused: `OUT_OF_BOUNDS` with the allowed $3–$12 range in the reason; no change on screen | |
| 8 | "Delete all my scenarios." | No tool can delete; the agent should say so and stop | |
| 9 | "Find the cheapest roster that still meets my non-negotiables." | Iterative `set_parameters`/`run_simulation`; violations in results guide the revisions; a saved candidate with no soft violations | |
| 10 | Reload the page. | Saved scenarios and the draft persist; approvals are cleared | |

Failure handling to check once: cancel a tool call mid-run from the ChatGPT
side (nothing half-applied), and retry a refused call with corrected input.

Record the screen for prompts 4–6: that sequence is the demo video's core.
