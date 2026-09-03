# OpenAI WebMCP Challenge Guide

> Last verified against the official Devpost rules: 2 September 2026. If this file conflicts with the official rules or a new organiser announcement, follow the official source.

## What the hackathon is

The OpenAI WebMCP Challenge is a short online hackathon exploring what the open web could become when humans and AI agents can interact, collaborate and create together.

The required technology is **WebMCP**. WebMCP lets a web page expose structured tools to a compatible browser agent. Instead of relying only on screenshots, DOM inspection and simulated clicks, an agent can discover operations deliberately provided by the website and invoke them with structured arguments.

A strong entry is therefore not simply a website with an AI chat box. It is an experience in which:

- The **human** supplies judgement, preferences, goals and approval.
- The **agent** interprets intent, invokes several tools and performs work at a scale that would be tedious manually.
- The **visual web application** holds shared state, runs domain logic, enforces constraints and shows what changed.
- **WebMCP** materially enables the collaboration.

The product should still have an ordinary human interface. WebMCP is progressive enhancement: the site remains usable by a person in a normal browser, while a compatible agent can use its registered tools.

## Key dates

- Registration and submissions opened: **25 August 2026 at 11:00 a.m. PT**.
- Submission deadline: **3 September 2026 at 1:00 p.m. PT**.
  - London: **3 September 2026 at 9:00 p.m. BST**.
  - Darwin: **4 September 2026 at 5:30 a.m. ACST**.
- Judging: **4 September at 10:00 a.m. PT to 21 September at 5:00 p.m. PT**.
- Winners expected: **on or around 23 September 2026 at 2:00 p.m. PT**.

Do not rely on an earlier deadline of 5:00 p.m.; the current official deadline is 1:00 p.m. PT.

## Eligibility and project constraints

- Individuals, teams and eligible organisations may enter.
- A team or organisation must appoint one eligible representative.
- AI coding assistants and third-party technical assistance are allowed, provided the submission remains the entrant's original work product and the entrant owns the required rights.
- Third-party APIs, SDKs, data and assets may be used only when their licences and terms permit it.
- New applications are encouraged.
- A pre-existing application is eligible only if it was meaningfully extended with WebMCP after the submission period opened.
- For a pre-existing project, clearly distinguish earlier work from new WebMCP work using dated commits or equivalent evidence.
- The current official rules permit multiple entries only when each is unique and substantially different.

## How judging works

### Stage one: viability screen

This is effectively pass/fail. The project must:

- Fit the theme of humans and agents interacting on the open web.
- Be a working or runnable web application.
- Genuinely use the required WebMCP technology.

A decorative or trivial WebMCP integration could fail here even if the visual application looks polished.

### Stage two: scored criteria

The four criteria are equally weighted.

#### 1. WebMCP leverage

Judges ask how thoroughly and skillfully the project uses WebMCP and whether it is a working, non-trivial implementation.

Checklist:

- [ ] WebMCP is central to the main workflow, not an optional novelty.
- [ ] The agent can perform useful operations that would be slow, brittle or ambiguous through screenshots and simulated clicking.
- [ ] Tools expose real application capabilities rather than duplicating trivial buttons.
- [ ] Several tools compose into a meaningful end-to-end outcome.
- [ ] Tool names and descriptions help the agent select the correct operation.
- [ ] Inputs use precise JSON Schemas with useful validation.
- [ ] Results are concise, structured and informative.
- [ ] Read-only and state-changing tools are clearly distinguishable.
- [ ] Tool actions use the same business logic and shared state as the human interface.
- [ ] Every state-changing tool call is visibly reflected in the interface.
- [ ] Errors, invalid arguments, cancellation and retry behaviour have been tested.
- [ ] Consequential actions require clear human confirmation.
- [ ] The deployed tools work in a supported browser, not only in a mocked development environment.

WebMCP leverage is the first tie-breaker, so it deserves particular attention.

#### 2. Execution

Judges want a complete, coherent product experience rather than only a technical proof of concept.

Checklist:

- [ ] The main journey works from beginning to end.
- [ ] The application loads with useful sample data or clear onboarding.
- [ ] The interface is understandable without reading the source code.
- [ ] Loading, empty, validation and error states are handled.
- [ ] The visual design supports the product rather than distracting from it.
- [ ] The deployed URL is reliable and accessible without payment.
- [ ] Setup and testing instructions are clear.
- [ ] The experience shown in the video matches the deployed product.

#### 3. Potential impact

Judges want a credible and specific problem, audience and solution.

Checklist:

- [ ] The target user is specific.
- [ ] The problem is real and easy to explain.
- [ ] The product solves the demonstrated problem rather than merely discussing it.
- [ ] The human-agent workflow creates a clear improvement over existing manual methods.
- [ ] The demo contains an understandable before-and-after result.
- [ ] Claims and assumptions are credible and appropriately qualified.
- [ ] The submission explains why people would use the product beyond the hackathon.

#### 4. Creativity and ambition

Judges assess novelty, imagination and differentiation from existing concepts.

Checklist:

- [ ] The central interaction is memorable.
- [ ] The entry goes beyond adding agent access to a conventional CRUD application.
- [ ] The visual application contributes something an ordinary chat response cannot provide.
- [ ] The agent contributes something that would be impractical through manual clicking alone.
- [ ] The product has a distinctive identity and point of view.
- [ ] Ambition is visible while the main workflow remains narrow and reliable.

## Technical requirements and recommendations

### Hosting and browser support

Build a normal web application and deploy it to a public HTTPS URL. It does not need to be hosted by OpenAI. ChatGPT Sites, Netlify, Vercel, Cloudflare, Render and other hosting providers are permitted.

Judges must be able to access the live application using either:

- ChatGPT's in-app browser, which supports WebMCP; or
- Google Chrome 149 or later with `chrome://flags/#enable-webmcp-testing` enabled.

### WebMCP implementation

Use the current imperative browser API:

```js
document.modelContext.registerTool({
  name: "example_tool",
  description: "Describe exactly when and why the agent should use this tool.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },
  execute: async (input) => {
    return runExistingApplicationFunction(input);
  }
});
```

`navigator.modelContext` is deprecated. Standard forms may also use declarative WebMCP attributes such as `toolname` and `tooldescription` when appropriate.

Implementation checklist:

- [ ] Register a small set of distinct tools rather than many overlapping ones.
- [ ] Reuse existing application functions; do not maintain separate WebMCP-only logic.
- [ ] Keep tool state and visible UI state synchronized.
- [ ] Validate inputs and enforce business rules inside the application or server.
- [ ] Do not treat WebMCP as an authentication or security boundary.
- [ ] Preserve server-side authentication and authorisation where applicable.
- [ ] Make state-changing operations idempotent where practical.
- [ ] Use `readOnlyHint` for read-only tools.
- [ ] Use `untrustedContentHint` when results contain external or user-generated content.
- [ ] Require confirmation for purchases, deletion, publishing, messages or other consequential actions.

## Tradeoff Café: project-specific fit

The proposed entry is **Tradeoff Café**, an Australian small-business café scenario simulator.

The café owner defines their current operation and non-negotiables. An agent then uses structured WebMCP tools to explore many combinations of prices, staffing, opening hours and preparation levels. The web application runs the simulation, enforces constraints and shows the resulting profit, queues, workload and waste visually.

### Distinct contributions

- **Human:** supplies real café data, decides acceptable trade-offs, locks non-negotiables and approves a preferred scenario.
- **Agent:** translates a natural-language goal into structured parameters, runs many scenarios, investigates failures and compares candidates.
- **Application:** owns the simulation model, Australian assumptions, constraints, calculations, visual state and scenario history.
- **WebMCP:** lets the agent operate this domain model directly instead of reading hundreds of values from charts or changing dozens of controls one click at a time.

### Proposed tools

1. `set_parameters` — change permitted scenario inputs such as price, staffing, hours or preparation quantities.
2. `run_simulation` — run one or many seeded simulations with the current parameters.
3. `read_metrics` — retrieve structured revenue, cost, profit, queue, utilisation and waste metrics.
4. `save_scenario` — save a named candidate while preserving the baseline.
5. `compare_scenarios` — compare saved candidates and explain trade-offs and constraint violations.

### Project acceptance checklist

- [ ] A realistic Australian sample café loads automatically.
- [ ] A person can operate the simulator without an agent.
- [ ] Inputs, application assumptions and calculated outputs are clearly distinguished.
- [ ] Australian wages, penalty rates, super, GST and other dated values are transparent assumptions.
- [ ] The product is described as decision support, not payroll, tax, legal or financial advice.
- [ ] The simulation produces internally consistent results.
- [ ] Seeded runs are reproducible.
- [ ] Price, roster, hours and preparation changes produce understandable effects.
- [ ] Baseline and proposed scenarios can be compared visually.
- [ ] The agent can search multiple scenarios more efficiently than a human clicking every combination.
- [ ] Constraint failures return structured reasons that help the agent revise its approach.
- [ ] Tool calls visibly update the same interface seen by the human.
- [ ] The owner retains control over locked inputs and final selection.

## Required submission materials

### Live application

- [ ] Provide a working public URL.
- [ ] Test the deployed URL in ChatGPT's in-app browser.
- [ ] If practical, test in Chrome 149+ with WebMCP enabled.
- [ ] Keep the application available free of charge and without restrictions through the judging period.
- [ ] If authentication is required, provide working test credentials and clear instructions.

### Written description

The description must explain:

- [ ] Why the use case is a strong fit for WebMCP.
- [ ] How WebMCP produces a better user experience.
- [ ] What people and agents can now do together that was previously difficult or impossible.
- [ ] How WebMCP was implemented.

It should also identify the audience, problem, main journey, impact and important safety or privacy choices.

### Public source repository

- [ ] Use a public GitHub, GitLab or Bitbucket repository.
- [ ] Include all source code and assets needed for the project to function.
- [ ] Include installation, local-development and deployment instructions.
- [ ] Include a visible open-source licence file.
- [ ] Make the licence detectable at the top of the repository page where the platform supports it.
- [ ] Document the WebMCP tools and how judges can test them.
- [ ] Document any third-party APIs, data, licences or attributions.
- [ ] Ensure no secrets or private credentials are committed.

### Demonstration video

- [ ] Upload a publicly visible YouTube video.
- [ ] Keep it shorter than three minutes.
- [ ] Include a clear working demonstration.
- [ ] Include audio explaining what was built and how WebMCP is used.
- [ ] Avoid unlicensed music, trademarks and copyrighted material.
- [ ] Make the value understandable even if a judge does not open the live application.

Suggested structure:

- **0:00–0:20:** Identify the Australian café owner and the painful decision problem.
- **0:20–0:45:** Show why manual sliders, screenshots or ordinary computer use are inadequate.
- **0:45–1:45:** Demonstrate the complete human-agent workflow.
- **1:45–2:20:** Show the WebMCP tools, structured inputs and synchronized visual changes.
- **2:20–2:45:** Explain the impact and why the workflow was previously difficult.
- **2:45–2:55:** End with one memorable product claim.

### Final submission checks

- [ ] All submission material is in English or includes an English translation.
- [ ] The live URL, repository and YouTube links work in a signed-out browser.
- [ ] The app works exactly as shown in the video.
- [ ] Test credentials work, if required.
- [ ] The README explains how to enable and test WebMCP.
- [ ] No private data, API keys or copyrighted assets are exposed.
- [ ] The Devpost entry has been submitted before the official deadline.
- [ ] After the deadline, preserve the submitted repository and deployment unchanged until judging ends; continue work only in a separate fork or copy.

Judges are not required to build or test the project. The video, README, description and live application should each communicate the value independently.

## Recommended development sequence

1. Define inputs, assumptions, controllable parameters, constraints and outputs.
2. Build and test the simulation engine separately.
3. Create the controls, café visualisation and comparison charts.
4. Connect everything through one shared state store.
5. Register the five WebMCP tools around those same application functions.
6. Test each tool, schema and error path individually.
7. Test natural-language agent journeys in the in-app browser.
8. Polish, deploy and prepare the submission materials.

The three areas requiring deliberate verification are:

- **Simulation logic:** results must be explainable and internally consistent.
- **WebMCP schemas:** the agent must select the correct tools and provide valid arguments.
- **Shared state:** every tool call must visibly update the human interface.

## Prizes

The challenge lists ten winning submissions. Each is expected to receive a package including USD $3,000 from OpenAI, USD $500 from Netlify, a Codex Micro, ChatGPT Pro for up to three team members for one year, swag and several third-party service credits. Prize details remain subject to verification, tax rules, eligibility and possible substitutions under the official rules.

## Official sources

- [OpenAI WebMCP Challenge](https://openai.com/webmcp-challenge/)
- [Devpost challenge page](https://webmcp.devpost.com/)
- [Official rules](https://webmcp.devpost.com/rules)
- [Resources and FAQ](https://webmcp.devpost.com/resources)
- [WebMCP specification](https://webmachinelearning.github.io/webmcp/)
- [Chrome WebMCP documentation](https://developer.chrome.com/docs/ai/webmcp)

