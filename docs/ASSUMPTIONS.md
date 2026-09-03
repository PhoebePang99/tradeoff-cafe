# Australian assumptions

> Tradeoff Cafe is decision support for exploring trade-offs. It is not payroll, tax, legal or financial advice.

Every Australian financial, employment and tax value used by the simulation is
registered in `src/lib/model/assumptions.ts` with an effective date and a source.
**This file is generated from that registry — edit the registry, not this table.**

Rows whose source begins *Modelling assumption* are not supported directly by café
data: they are transparent modelling choices, and the reason for each is in its note.
Award rates were cross-checked against published 2026–27 summaries of the Restaurant
Industry Award 2020 (MA000119) rather than against the Fair Work Ombudsman pay guide
itself; confirm them before using any figure for payroll.

## Employment and wages

| Key | Label | Value | Unit | Effective from | Source | Note |
|-----|-------|-------|------|----------------|--------|------|
| `annualWageReviewIncrease` | Annual Wage Review increase applied to award rates | 4.75 | % | 2026-07-01 | Fair Work Commission — Annual Wage Review 2026 decision | Applies from the first full pay period on or after 1 July 2026. |
| `awardLevel2HourlyRate` | Award Level 2 base hourly rate (adult, permanent ordinary hours) | $27.08 | AUD/hour | 2026-07-01 | Fair Work Commission — Restaurant Industry Award 2020 (MA000119); rates per the Annual Wage Review 2026 decision | Cross-checked against published 2026–27 award rate summaries, not against the Fair Work Ombudsman pay guide PDF. Confirm the current figure before using it for payroll. |
| `awardLevel3HourlyRate` | Award Level 3 base hourly rate (adult, permanent ordinary hours) | $27.97 | AUD/hour | 2026-07-01 | Fair Work Commission — Restaurant Industry Award 2020 (MA000119); rates per the Annual Wage Review 2026 decision | Cross-checked against published 2026–27 award rate summaries, not against the Fair Work Ombudsman pay guide PDF. Confirm the current figure before using it for payroll. |
| `awardLevel4HourlyRate` | Award Level 4 base hourly rate (adult, permanent ordinary hours) | $29.45 | AUD/hour | 2026-07-01 | Fair Work Commission — Restaurant Industry Award 2020 (MA000119); rates per the Annual Wage Review 2026 decision | Cross-checked against published 2026–27 award rate summaries, not against the Fair Work Ombudsman pay guide PDF. Confirm the current figure before using it for payroll. |
| `casualLoading` | Casual loading | 0.25 | ratio of base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 11 — Casual employees | Already built into the casual penalty multipliers below; it is registered separately so the interface can show it. |
| `casualMinimumEngagementHours` | Casual minimum engagement per shift | 2 | hours | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 11 — Casual employees | A roster that puts someone on for less than this raises a warning; the model never silently pads the shift. |
| `modernAward` | Modern award applied | Restaurant Industry Award 2020 (MA000119) | award | 2020-02-04 | Fair Work Commission — modern award MA000119 | A café whose principal purpose is serving food and beverages is usually covered by MA000119. Some cafés attached to a hotel or accommodation business fall under the Hospitality Industry (General) Award 2020 (MA000009) instead. |
| `penaltyWeekdayCasual` | Monday–Friday multiplier — casual | 1.25 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates | Inclusive of the 25% casual loading. |
| `penaltyWeekdayPermanent` | Monday–Friday multiplier — permanent | 1 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates |  |
| `penaltyPublicHolidayCasual` | Public holiday multiplier — casual | 2.5 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates | Registered for transparency only; not applied in a representative week. |
| `penaltyPublicHolidayPermanent` | Public holiday multiplier — permanent | 2.25 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates | Registered for transparency only. One representative trading week contains no public holiday, so this multiplier is never applied. |
| `penaltySaturdayCasual` | Saturday multiplier — casual | 1.5 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates | Inclusive of the casual loading. |
| `penaltySaturdayPermanent` | Saturday multiplier — permanent | 1.25 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates |  |
| `penaltySundayCasual` | Sunday multiplier — casual | 1.75 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates | Secondary summaries disagree: some report 150% for Introductory–Level 2 casuals and 175% for Levels 3–6. This model applies 175% to every role, which is the conservative (higher-cost) reading. Verify against the Fair Work Ombudsman pay guide before payroll. |
| `penaltySundayPermanent` | Sunday multiplier — permanent | 1.5 | × base rate | 2020-02-04 | Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates |  |
| `superannuationGuaranteeRate` | Superannuation guarantee | 0.12 | ratio of ordinary time earnings | 2025-07-01 | Australian Taxation Office — super guarantee percentage | 12% is the final legislated rate and still applies in 2026–27. |
| `workersCompensationRate` | Workers compensation premium | 0.02 | ratio of wages | 2026-07-01 | Modelling assumption (not directly supported by café data) | Indicative rate for a NSW café or restaurant. Real premiums depend on the insurer's classification, claims history and wages declared. |

## Tax

| Key | Label | Value | Unit | Effective from | Source | Note |
|-----|-------|-------|------|----------------|--------|------|
| `gstRate` | GST rate | 0.1 | ratio | 2000-07-01 | A New Tax System (Goods and Services Tax) Act 1999 (Cth) | Menu prices are entered including GST; the profit and loss uses ex-GST revenue. |
| `payrollTaxThresholdNsw` | NSW payroll tax threshold | $1,200,000 | AUD/year of wages | 2026-07-01 | Revenue NSW — payroll tax rates and thresholds | Shown for context; the café's wages bill is compared against it, not taxed by it. |
| `payrollTaxRate` | Payroll tax rate applied | 0 | % of wages | 2026-07-01 | Revenue NSW — payroll tax rates and thresholds | NSW charges 5.45% only on wages above the $1.2m annual threshold. A single small café is well below it, so this model applies 0%. |

## Costs

| Key | Label | Value | Unit | Effective from | Source | Note |
|-----|-------|-------|------|----------------|--------|------|
| `cardFeePercent` | Blended merchant service fee | 1.1 | % of card revenue | 2026-07-01 | Modelling assumption (not directly supported by café data) | A blend of debit and credit acceptance costs on a small-business plan. Charged on revenue including GST, because that is what the customer taps. |
| `costOfSalesBenchmarkPercent` | Cost of sales benchmark for cafés | 36 | % of revenue ex GST | 2026-07-01 | Australian Taxation Office — small business benchmarks, cafés and restaurants | Reference only. Never used in a calculation; shown so the owner can see whether the simulated café is inside the industry range. |
| `labourBenchmarkPercent` | Labour benchmark for cafés | 35 | % of revenue ex GST | 2026-07-01 | Modelling assumption (not directly supported by café data) | Reference only. Australian café operators commonly quote a healthy range of roughly 30–38% once penalties and superannuation are included. |
| `cardShareOfSales` | Share of sales taken by card | 0.9 | ratio of revenue | 2026-07-01 | Modelling assumption (not directly supported by café data) | Cash is now a small minority of café payments; the exact split is café-specific. |
| `wasteFactorCoffee` | Waste factor — coffee | 0.15 | ratio of unsold prepared cost | 2026-07-01 | Modelling assumption (not directly supported by café data) | Coffee is made to order, so only milk left in jugs and purged shots are written off. |
| `wasteFactorFood` | Waste factor — food | 1 | ratio of unsold prepared cost | 2026-07-01 | Modelling assumption (not directly supported by café data) | Prepared café food is not saleable the next day. |
| `wasteFactorOtherDrinks` | Waste factor — other drinks | 0.4 | ratio of unsold prepared cost | 2026-07-01 | Modelling assumption (not directly supported by café data) | Batched juices and syrups spoil; canned and bottled stock carries over. |

## Demand

| Key | Label | Value | Unit | Effective from | Source | Note |
|-----|-------|-------|------|----------------|--------|------|
| `demandNoiseCv` | Day-to-day demand variability | 0.18 | coefficient of variation | 2026-07-01 | Modelling assumption (not directly supported by café data) | Applied as a lognormal multiplier on each simulated day, standing in for weather, events and school terms. |
| `arrivalPriceElasticity` | Elasticity of footfall to the overall price index | -0.3 | % change in arrivals per % change in prices | 2026-07-01 | Modelling assumption (not directly supported by café data) | Kept separate from the per-group elasticities so a price rise does not shrink both the crowd and each basket by the same reasoning twice. |
| `hoursRampMinutes` | Opening and closing ramp | 45 | minutes | 2026-07-01 | Modelling assumption (not directly supported by café data) | The first and last minutes of trading run lighter than the daypart average, so extending hours by 15 minutes adds less than a full quarter-hour of trade. |
| `priceElasticityCoffee` | Own-price elasticity — coffee | -0.35 | % change in items per % change in price | 2026-07-01 | Modelling assumption (not directly supported by café data) | Habitual daily coffee is the least price-sensitive line in a café. |
| `priceElasticityFood` | Own-price elasticity — food | -0.75 | % change in items per % change in price | 2026-07-01 | Modelling assumption (not directly supported by café data) | Food is the discretionary part of the basket and the easiest to skip or take elsewhere. |
| `priceElasticityOtherDrinks` | Own-price elasticity — other drinks | -0.6 | % change in items per % change in price | 2026-07-01 | Modelling assumption (not directly supported by café data) | Juices, chai and soft drinks are an add-on rather than the reason for the visit, so they give way sooner than coffee. |
| `referenceFlatWhitePrice` | Reference metro flat white price | $5.60 | AUD incl. GST | 2026-07-01 | Modelling assumption (not directly supported by café data) | Informed by 2026 Australian metropolitan café price reporting, which puts a standard flat white around AUD 5.50–7.00 depending on city and suburb. |
| `balkSteepness` | Steepness of the walk-away curve | 1.8 | logistic slope per minute | 2026-07-01 | Modelling assumption (not directly supported by café data) | Probability of walking away is logistic in the expected wait, centred on the wait tolerance. |
| `waitToleranceMinutes` | Wait at which half of arrivals walk away | 6 | minutes | 2026-07-01 | Modelling assumption (not directly supported by café data) | Café queues are short-fuse: most people glance at the line, estimate the wait and leave rather than join it. |

## Operations

| Key | Label | Value | Unit | Effective from | Source | Note |
|-----|-------|-------|------|----------------|--------|------|
| `baristaCoffeePenaltyWithoutFoh` | Coffee throughput while the barista also works the register | 0.65 | × normal throughput | 2026-07-01 | Modelling assumption (not directly supported by café data) | Stepping away to the register between shots costs roughly a third of espresso throughput. |
| `coffeesPerBaristaHour` | Coffees per barista hour | 45 | drinks/hour | 2026-07-01 | Modelling assumption (not directly supported by café data) | Sustainable throughput on a two-group machine with a dedicated barista, below the short-burst peak. |
| `fohFoodItemsPerHourWithoutKitchen` | Food items front of house can serve with no kitchen rostered | 10 | items/hour | 2026-07-01 | Modelling assumption (not directly supported by café data) | Fallback rule: with no cook on, food sales are limited to items already prepared and simply handed over. |
| `foodItemsPerKitchenHour` | Food items per kitchen hour | 28 | items/hour | 2026-07-01 | Modelling assumption (not directly supported by café data) | One cook on a café brunch menu, including plating and pass, at roughly two minutes an item. |
| `baristaOrdersPerHourWithoutFoh` | Orders a barista can take with no front of house rostered | 28 | orders/hour | 2026-07-01 | Modelling assumption (not directly supported by café data) | Fallback rule: with nobody on the register the barista serves the counter as well. |
| `ordersPerFohHour` | Orders per front of house hour | 55 | orders/hour | 2026-07-01 | Modelling assumption (not directly supported by café data) | Taking an order, taking payment and clearing, at roughly 65 seconds per customer. |

## Model-scope limits (not registry values)

Two limits are properties of the model rather than dated Australian values, so
they live on the café profile and in `PARAMETER_BOUNDS` instead of the registry.
Both are modelling judgements; see `docs/DECISIONS.md` for the full reasoning.

| Limit | Value | Where | Note |
|-------|-------|-------|------|
| Modelled trading window | 06:00–17:00 | `DAYPART_WINDOWS`, `PARAMETER_BOUNDS.openAt`/`closeAt`/`tradingHours` | The sample café carries arrival rates for three dayparts inside this envelope only, so trading times are bounded to it (open 06:00–16:00, close 07:00–17:00, span 1–11 h). An evening café is out of scope, not a blank week: hours outside the grid are charged as labour, simulated with no arrivals, and reported in `RunMetrics.warnings`. |
| Competitor substitution | tolerance 1.10, steepness 2.0, applied per product group weighted by spend share | `CafeDemandModel.competitorPriceTolerance` / `competitorSubstitutionSteepness` | Regulars absorb about a 10% premium on the local going rate; past that, each group's own premium sends customers to one of the three cafés inside a five-minute walk. Nobody's till data records the customers who went elsewhere, so this is a judgement about the neighbourhood, not a measurement of the café. |

---

Generated from 42 registry entries.
