/**
 * Turning metrics into sentences.
 *
 * Both a person skimming the results panel and an agent reading a tool response
 * need the same thing: what changed, by how much, and what it cost. Numbers go
 * through `src/lib/format.ts` so a sentence and a stat tile never disagree about
 * rounding.
 */

import {
  EM_DASH,
  formatAud,
  formatCount,
  formatDeltaMagnitude,
  formatFractionAsPercent,
  formatHours,
  formatMinutes,
  formatPercent,
  deltaDirection,
} from "../format";
import type { DeltaUnit } from "../format";
import {
  DAYPART_LABELS,
  DAY_TYPE_LABELS,
  METRIC_KEYS,
  METRIC_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
} from "../model/types";
import type {
  BetterWhen,
  ConstraintViolation,
  MetricDelta,
  MetricFormat,
  MetricKey,
  MetricsSummary,
  RunMetrics,
  ViolationSource,
} from "../model/types";

/** Deltas smaller than the display precision are reported as no change. */
function deltaUnitFor(format: MetricFormat): DeltaUnit {
  switch (format) {
    case "aud":
      return "aud";
    case "percent":
      return "points";
    case "minutes":
      return "minutes";
    case "hours":
      return "hours";
    case "ratio":
      // A 0–1 ratio reads far better as percentage points once scaled by 100.
      return "points";
    case "count":
      return "count";
  }
}

/**
 * The unsigned size of a change.
 *
 * `formatDeltaMagnitude` is signed by design ("+$40" / "−$40"), but a sentence
 * already carries its direction in the verb. "Falls by +$40" contradicts itself
 * to a reader and points an agent the wrong way, so the sign is stripped here.
 */
const LEADING_SIGN = /^[+−-]/;

function magnitudeText(displayDelta: number, unit: DeltaUnit): string {
  return formatDeltaMagnitude(Math.abs(displayDelta), unit).replace(LEADING_SIGN, "");
}

/** A ratio metric is stored 0–1 but spoken in percentage points. */
function displayScale(format: MetricFormat): number {
  return format === "ratio" ? 100 : 1;
}

export function formatMetricValue(value: number, format: MetricFormat): string {
  switch (format) {
    case "aud":
      return formatAud(value);
    case "percent":
      return formatPercent(value);
    case "minutes":
      return formatMinutes(value);
    case "hours":
      return formatHours(value);
    case "ratio":
      return formatFractionAsPercent(value);
    case "count":
      return formatCount(value);
  }
}

/* ------------------------------------------------------------------ *
 * One scenario, described
 * ------------------------------------------------------------------ */

/**
 * Plain-English sentences describing a finished week.
 *
 * The ratio metrics in `MetricsSummary` are defined as 0 when their denominator
 * is 0 (see the note on `MetricsSummary` in the model), which is a placeholder,
 * not a measurement. A week that takes nothing and loses the overheads has no
 * operating margin at all, so the clauses that would quote one are dropped here
 * rather than printing "an operating margin of 0.0%" over a $5,240 loss.
 */
export function describeSummary(summary: MetricsSummary): string[] {
  const sentences: string[] = [];
  const tookMoney = Number.isFinite(summary.revenueExGst) && summary.revenueExGst > 0;
  const anyoneCame = Number.isFinite(summary.customersArrived) && summary.customersArrived > 0;

  sentences.push(
    anyoneCame
      ? `The week takes ${formatAud(summary.revenueExGst)} ex GST from ${formatCount(
          summary.customersServed,
        )} customers served, with ${formatPercent(summary.customersLostPercent)} of arrivals walking away.`
      : `The week takes ${formatAud(summary.revenueExGst)} ex GST: nobody walked up to the counter.`,
  );

  sentences.push(
    tookMoney
      ? `Cost of sales is ${formatAud(summary.costOfSales)} and labour ${formatAud(
          summary.labourCost,
        )}, which is ${formatPercent(summary.labourPercentOfRevenue)} of revenue across ${formatHours(
          summary.staffHours,
        )} of rostered time.`
      : `Cost of sales is ${formatAud(summary.costOfSales)} and labour ${formatAud(
          summary.labourCost,
        )} across ${formatHours(
          summary.staffHours,
        )} of rostered time, with no revenue to measure either against.`,
  );

  const verb = summary.operatingProfit >= 0 ? "keeps" : "loses";
  sentences.push(
    tookMoney
      ? `After ${formatAud(summary.overheads)} of overheads the café ${verb} ${formatAud(
          Math.abs(summary.operatingProfit),
        )} a week, an operating margin of ${formatPercent(summary.operatingMarginPercent)}.`
      : `After ${formatAud(summary.overheads)} of overheads the café ${verb} ${formatAud(
          Math.abs(summary.operatingProfit),
        )} a week; with no revenue there is no operating margin to quote.`,
  );

  sentences.push(
    `The average customer waits ${formatMinutes(
      summary.avgWaitMinutes,
    )}; nine in ten are served inside ${formatMinutes(summary.p90WaitMinutes)}, and the longest queue reaches ${formatCount(
      summary.maxQueue,
    )} people.`,
  );

  sentences.push(
    summary.costOfSales > 0
      ? `Waste costs ${formatAud(summary.wasteCost)}, ${formatPercent(
          summary.wastePercentOfCostOfSales,
        )} of cost of sales.`
      : `Waste costs ${formatAud(summary.wasteCost)}; nothing was bought in, so there is no cost of sales to compare it with.`,
  );

  // Only worth saying when it happened: an unstaffed station or an empty tray is
  // invisible in revenue, which simply never arrives.
  if (summary.itemsUnmet >= 1) {
    sentences.push(
      `Customers at the counter asked for ${formatCount(
        summary.itemsUnmet,
      )} items the café could not hand over, because a station had nobody on it or the tray was already empty.`,
    );
  }

  const utilisation = STAFF_ROLES.map(
    (role) =>
      `${STAFF_ROLE_LABELS[role].toLowerCase()} ${formatFractionAsPercent(
        role === "barista"
          ? summary.utilisationBarista
          : role === "frontOfHouse"
            ? summary.utilisationFrontOfHouse
            : summary.utilisationKitchen,
      )}`,
  ).join(", ");
  sentences.push(`Staff are busy for ${utilisation} of their rostered hours.`);

  return sentences;
}

/** Where the week hurts most, named by cell. */
export function describeWorstCell(run: RunMetrics): string | null {
  const worst = run.wait.worstCell;
  if (!worst) return null;
  return `The longest average wait is ${formatMinutes(worst.avgWaitMinutes)} at ${
    DAY_TYPE_LABELS[worst.dayType]
  } ${DAYPART_LABELS[worst.daypart].toLowerCase()}.`;
}

/* ------------------------------------------------------------------ *
 * Two scenarios, compared
 * ------------------------------------------------------------------ */

function directionFor(
  displayDelta: number,
  unit: DeltaUnit,
  betterWhen: BetterWhen,
): MetricDelta["direction"] {
  const movement = deltaDirection(displayDelta, unit);
  if (movement === "flat" || betterWhen === "neutral") return "same";
  if (movement === "up") return betterWhen === "higher" ? "better" : "worse";
  return betterWhen === "higher" ? "worse" : "better";
}

function sentenceFor(
  metric: MetricKey,
  reference: number,
  candidate: number,
  deltaPercent: number | null,
): string {
  const label = METRIC_LABELS[metric];
  const scale = displayScale(label.format);
  const unit = deltaUnitFor(label.format);
  const displayDelta = (candidate - reference) * scale;
  const movement = deltaDirection(displayDelta, unit);

  if (movement === "flat") {
    return `${label.label} is unchanged at ${formatMetricValue(candidate, label.format)}.`;
  }

  const verb = movement === "up" ? "rises" : "falls";
  const magnitude = magnitudeText(displayDelta, unit);
  const share =
    deltaPercent === null ? "" : ` (${formatPercent(Math.abs(deltaPercent))} ${verb === "rises" ? "up" : "down"})`;

  return `${label.label} ${verb} by ${magnitude}${share}, to ${formatMetricValue(
    candidate,
    label.format,
  )}.`;
}

/**
 * Every headline metric compared, in a stable order. `deltaPercent` is null when
 * the reference is zero so no caller ever has to print an infinite change.
 */
export function describeDeltas(
  reference: MetricsSummary,
  candidate: MetricsSummary,
): MetricDelta[] {
  return METRIC_KEYS.map((metric) => {
    const label = METRIC_LABELS[metric];
    const referenceValue = reference[metric];
    const candidateValue = candidate[metric];
    const delta = candidateValue - referenceValue;
    const deltaPercent =
      referenceValue !== 0 && Number.isFinite(referenceValue)
        ? (delta / Math.abs(referenceValue)) * 100
        : null;

    return {
      metric,
      label: label.label,
      unit: label.unit,
      reference: referenceValue,
      candidate: candidateValue,
      delta,
      deltaPercent,
      direction: directionFor(delta * displayScale(label.format), deltaUnitFor(label.format), label.betterWhen),
      sentence: sentenceFor(metric, referenceValue, candidateValue, deltaPercent),
    };
  });
}

/** Ordering used when picking what to talk about first. */
const TRADEOFF_PRIORITY: readonly MetricKey[] = [
  "operatingProfit",
  "customersLostPercent",
  // Footfall is the price lever's real cost. Left out, a price rise reads as a
  // free gain: profit up, waits down, nothing worse — while fewer people came in.
  "customersServed",
  "avgWaitMinutes",
  "labourPercentOfRevenue",
  "wastePercentOfCostOfSales",
  "revenueExGst",
  "utilisationOverall",
];

function priorityOf(metric: MetricKey): number {
  const index = TRADEOFF_PRIORITY.indexOf(metric);
  return index < 0 ? TRADEOFF_PRIORITY.length : index;
}

function clauseFor(delta: MetricDelta): string {
  const label = METRIC_LABELS[delta.metric];
  const scale = displayScale(label.format);
  const unit = deltaUnitFor(label.format);
  const movement = deltaDirection(delta.delta * scale, unit);
  const verb = movement === "up" ? "rises" : "falls";
  const magnitude = magnitudeText(delta.delta * scale, unit);
  const share = delta.deltaPercent === null ? "" : ` (${formatPercent(Math.abs(delta.deltaPercent))})`;
  return `${label.label.toLowerCase()} ${verb} ${magnitude}${share}`;
}

/**
 * Codes that come from the award rather than from the owner's own preferences.
 * Used only when a violation arrives without an explicit `source`, which is how
 * every producer wrote them before the field existed.
 */
const AWARD_VIOLATION_CODES: ReadonlySet<string> = new Set(["BELOW_MINIMUM_ENGAGEMENT"]);

/** Who a rule belongs to: the owner, the award, or the model's own structure. */
export function violationSource(violation: ConstraintViolation): ViolationSource {
  if (violation.source) return violation.source;
  if (AWARD_VIOLATION_CODES.has(violation.code)) return "award";
  return violation.code.startsWith("OWNER_") ? "owner" : "structural";
}

/**
 * The headline trade-off, as the owner would say it: what you gain, then what it
 * costs you. Constraint breaches are appended so a scenario that "wins" while
 * breaking a non-negotiable cannot look like an unqualified win.
 */
export function tradeoffSentences(
  deltas: readonly MetricDelta[],
  violations: readonly ConstraintViolation[] = [],
): string[] {
  const moved = deltas.filter((delta) => delta.direction !== "same");
  const better = moved
    .filter((delta) => delta.direction === "better")
    .sort((a, b) => priorityOf(a.metric) - priorityOf(b.metric));
  const worse = moved
    .filter((delta) => delta.direction === "worse")
    .sort((a, b) => priorityOf(a.metric) - priorityOf(b.metric));

  const sentences: string[] = [];

  if (better.length === 0 && worse.length === 0) {
    sentences.push("Nothing measurable changes between these two scenarios.");
  } else if (better.length > 0 && worse.length > 0) {
    sentences.push(
      `${capitalise(clauseFor(better[0]))} but ${clauseFor(worse[0])}.`,
    );
    if (better.length > 1 || worse.length > 1) {
      const extras = [...better.slice(1, 2), ...worse.slice(1, 2)].map(clauseFor);
      if (extras.length > 0) sentences.push(`${capitalise(extras.join(", and "))}.`);
    }
  } else if (better.length > 0) {
    const listed = better.slice(0, 2).map(clauseFor).join(", and ");
    sentences.push(`${capitalise(listed)}, with nothing measurably worse.`);
  } else {
    const listed = worse.slice(0, 2).map(clauseFor).join(", and ");
    sentences.push(`${capitalise(listed)}, with nothing measurably better.`);
  }

  const hard = violations.filter((violation) => violation.severity === "hard");
  const soft = violations.filter((violation) => violation.severity === "soft");

  if (hard.length > 0) {
    sentences.push(
      `This scenario cannot run as written: ${hard[0].message}${hard.length > 1 ? ` (${hard.length - 1} more)` : ""}`,
    );
  }
  // Soft violations are two different animals and must not be spoken of as one.
  // An award minimum engagement is law; calling it a limit "the owner set"
  // invites them to turn it off, and the brief requires employment values to keep
  // their provenance visible.
  const employmentRules = soft.filter((violation) => violationSource(violation) === "award");
  // Anything not identifiably from the award is the owner's to answer for, which
  // is the safe direction: it never puts a legal rule in the owner's mouth.
  const ownerLimits = soft.filter((violation) => violationSource(violation) !== "award");

  if (ownerLimits.length > 0) {
    sentences.push(
      `It also breaks ${ownerLimits.length === 1 ? "a limit" : `${ownerLimits.length} limits`} the owner set: ${ownerLimits[0].message}`,
    );
  }
  if (employmentRules.length > 0) {
    sentences.push(
      `It also breaks ${
        employmentRules.length === 1 ? "an employment rule" : `${employmentRules.length} employment rules`
      }: ${employmentRules[0].message}`,
    );
  }

  return sentences;
}

function capitalise(text: string): string {
  return text.length === 0 ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

/** Short label for a delta, for a table cell: "▲ +$412" style handled by format.ts. */
export function deltaDisplay(delta: MetricDelta): string {
  const label = METRIC_LABELS[delta.metric];
  const scaled = delta.delta * displayScale(label.format);
  const unit = deltaUnitFor(label.format);
  if (deltaDirection(scaled, unit) === "flat") return EM_DASH;
  return formatDeltaMagnitude(scaled, unit);
}
