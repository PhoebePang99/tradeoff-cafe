"use client";

/**
 * The profit and loss with its arithmetic left showing.
 *
 * Every figure on this card — each multiplicand, each "a × b", each subtotal and
 * the final subtraction — is read straight off `SimulationResult.working`, which
 * the engine assembled from the same numbers it costed the week with. Nothing
 * here multiplies, divides, adds or negates a café number: if a row could not be
 * printed from a field of `working`, the field belongs in `working`.
 *
 * That is the whole point of the panel. An owner who cannot reproduce the
 * headline profit by reading down this column would be right not to believe it,
 * and a ledger that did its own arithmetic could disagree with the engine
 * without either of them being wrong.
 */

import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";

import { AssumptionsSheet } from "@/components/assumptions";
import { Button, Card, Skeleton, Tabs } from "@/components/ui";
import {
  formatAud,
  formatCount,
  formatDeduction,
  formatDivisor,
  formatFractionAsPercent,
  formatHours,
  formatIsoDate,
  formatMultiplier,
  formatPercent,
  humanise,
} from "@/lib/format";
import {
  DAY_TYPES,
  DAY_TYPE_LABELS,
  OVERHEAD_KEYS,
  OVERHEAD_LABELS,
  PRODUCT_GROUPS,
  PRODUCT_GROUP_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  listAssumptions,
} from "@/lib/model";
import type { AssumptionKey, ProfitAndLossWorking, SimulationResult } from "@/lib/model";
import { BASELINE_ID, DRAFT_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useComparisonPair } from "@/store/selectors";

import { isSameAsBaseline } from "./metrics";

/* ------------------------------------------------------------------ *
 * Open/closed: a browser preference, not domain state
 * ------------------------------------------------------------------ */

const OPEN_KEY = "tradeoff-cafe:ui:working-open:v1";

const listeners = new Set<() => void>();

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(OPEN_KEY) === "1";
  } catch {
    // Private windows and blocked site data throw on access. A ledger that
    // opens closed is a smaller problem than a page that will not render.
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Server and first client render agree on "closed", then re-render. */
function serverSnapshot(): boolean {
  return false;
}

function writeOpen(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(OPEN_KEY, "1");
    else window.localStorage.removeItem(OPEN_KEY);
  } catch {
    // Nothing to do: the panel simply forgets between visits.
  }
  for (const listener of listeners) listener();
}

/* ------------------------------------------------------------------ *
 * The rows
 * ------------------------------------------------------------------ */

type RowWeight = "line" | "subtotal" | "total";

interface LedgerRowProps {
  description: ReactNode;
  /** The arithmetic, in mono: "1,812 sold × $5.60". */
  formula?: ReactNode;
  /** Already formatted by `src/lib/format.ts` — never a raw number. */
  amount: string;
  /** A second, quieter line under the amount. */
  note?: ReactNode;
  /** A second, quieter line under the description. */
  sub?: ReactNode;
  weight?: RowWeight;
  indent?: boolean;
}

const RULE: Record<RowWeight, string> = {
  line: "1px solid var(--oat)",
  subtotal: "1px solid var(--ink)",
  total: "1px solid var(--ink)",
};

const DESCRIPTION_WEIGHT: Record<RowWeight, number> = { line: 400, subtotal: 600, total: 700 };
const AMOUNT_SIZE: Record<RowWeight, number> = { line: 15, subtotal: 16, total: 18 };

function LedgerRow({
  description,
  formula,
  amount,
  note,
  sub,
  weight = "line",
  indent = false,
}: LedgerRowProps) {
  return (
    <div
      className="flex items-baseline justify-between gap-4 py-2"
      style={{ borderTop: RULE[weight], paddingLeft: indent ? 16 : 0 }}
    >
      <span className="min-w-0">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[14px]" style={{ fontWeight: DESCRIPTION_WEIGHT[weight] }}>
            {description}
          </span>
          {formula ? <span className="num text-[12px] text-char">{formula}</span> : null}
        </span>
        {sub ? <span className="mt-0.5 block text-[12px] text-char">{sub}</span> : null}
      </span>

      <span className="shrink-0 text-right" style={{ minWidth: 96 }}>
        <span
          className="num block"
          style={{ fontSize: AMOUNT_SIZE[weight], fontWeight: weight === "total" ? 700 : 400 }}
        >
          {amount}
        </span>
        {note ? <span className="num block text-[12px] text-char">{note}</span> : null}
      </span>
    </div>
  );
}

/** One named part of the profit and loss, with the assumptions it rests on. */
function LedgerSection({
  title,
  assumptionKeys,
  assumptionsNote,
  children,
}: {
  title: string;
  assumptionKeys?: readonly AssumptionKey[];
  assumptionsNote?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col">
      <h4 className="display" style={{ margin: "0 0 4px", fontSize: 17, lineHeight: 1.2 }}>
        {title}
      </h4>
      {children}
      <AssumptionsCaption keys={assumptionKeys} note={assumptionsNote} />
    </section>
  );
}

/**
 * The dated values this section's arithmetic rests on, named and dated from the
 * registry itself so a rate that changes there changes here in the same commit.
 */
function AssumptionsCaption({ keys, note }: { keys?: readonly AssumptionKey[]; note?: string }) {
  const named = keys === undefined ? [] : keys;
  const listed = listAssumptions().filter((assumption) =>
    (named as readonly string[]).includes(assumption.key),
  );

  return (
    <p className="caption mt-3 leading-relaxed" style={{ margin: "12px 0 0", textTransform: "none" }}>
      {note ? <span>{note} </span> : null}
      {listed.map((assumption, index) => (
        <span key={assumption.key}>
          {index > 0 ? " · " : null}
          {assumption.label} <span className="num">({formatIsoDate(assumption.effectiveDate)})</span>
        </span>
      ))}{" "}
      <AssumptionsSheet triggerLabel="Read every assumption and its date" triggerStyle="link" />
    </p>
  );
}

/* ------------------------------------------------------------------ *
 * Which assumption each section rests on
 * ------------------------------------------------------------------ */

const REVENUE_ASSUMPTIONS: readonly AssumptionKey[] = ["gstRate"];

const COST_OF_SALES_ASSUMPTIONS: readonly AssumptionKey[] = [
  "wasteFactorCoffee",
  "wasteFactorOtherDrinks",
  "wasteFactorFood",
];

const LABOUR_ASSUMPTIONS: readonly AssumptionKey[] = [
  "modernAward",
  "awardLevel2HourlyRate",
  "awardLevel3HourlyRate",
  "awardLevel4HourlyRate",
  "casualLoading",
  "penaltyWeekdayCasual",
  "penaltySaturdayCasual",
  "penaltySundayCasual",
  "superannuationGuaranteeRate",
  "workersCompensationRate",
  "payrollTaxRate",
];

const OVERHEAD_ASSUMPTIONS: readonly AssumptionKey[] = ["cardShareOfSales", "cardFeePercent"];

/* ------------------------------------------------------------------ *
 * The five sections
 * ------------------------------------------------------------------ */

const MINUS = "−";

function RevenueSection({ working }: { working: ProfitAndLossWorking }) {
  const { revenue } = working;
  return (
    <LedgerSection title="Revenue" assumptionKeys={REVENUE_ASSUMPTIONS}>
      {PRODUCT_GROUPS.map((group) => {
        const line = revenue.byGroup[group];
        return (
          <LedgerRow
            key={group}
            description={PRODUCT_GROUP_LABELS[group]}
            formula={`${formatCount(line.itemsSold)} sold × ${formatAud(line.price, { decimals: 2 })}`}
            amount={formatAud(line.incGst)}
          />
        );
      })}
      <LedgerRow description="Takings incl. GST" amount={formatAud(revenue.incGst)} weight="subtotal" />
      <LedgerRow
        description="less GST"
        formula={`${formatDivisor(revenue.gstDivisor)} · ${formatFractionAsPercent(revenue.gstRate)} is already in the menu price`}
        amount={formatDeduction(revenue.gst)}
      />
      <LedgerRow description="Revenue ex GST" amount={formatAud(revenue.exGst)} weight="total" />
    </LedgerSection>
  );
}

function CostOfSalesSection({ working }: { working: ProfitAndLossWorking }) {
  const { costOfSales } = working;
  return (
    <LedgerSection title="Cost of sales" assumptionKeys={COST_OF_SALES_ASSUMPTIONS}>
      {PRODUCT_GROUPS.map((group) => {
        const line = costOfSales.byGroup[group];
        return (
          <Fragment key={group}>
            <LedgerRow
              description={PRODUCT_GROUP_LABELS[group]}
              formula={`${formatCount(line.itemsSold)} sold × ${formatAud(line.unitCost, { decimals: 2 })}`}
              amount={formatAud(line.soldCost)}
            />
            <LedgerRow
              indent
              description="wasted"
              formula={`${formatCount(line.itemsWasted, 1)} × ${formatAud(line.unitCost, { decimals: 2 })} · ${formatFractionAsPercent(line.wasteFactor)} of what was prepared and not sold`}
              amount={formatAud(line.wasteCost)}
            />
          </Fragment>
        );
      })}
      <LedgerRow
        description="Cost of sales"
        amount={formatAud(costOfSales.total)}
        note={`${formatAud(costOfSales.wasteCost)} of it waste`}
        weight="total"
      />
    </LedgerSection>
  );
}

function LabourSection({ working }: { working: ProfitAndLossWorking }) {
  const { labour } = working;

  return (
    <LedgerSection title="Labour" assumptionKeys={LABOUR_ASSUMPTIONS}>
      {STAFF_ROLES.map((role) => {
        const line = labour.byRole[role];
        const multipliers = DAY_TYPES.map(
          (dayType) =>
            `${DAY_TYPE_LABELS[dayType]} ${formatHours(line.hoursByDayType[dayType])} ${formatMultiplier(
              labour.penaltyMultiplier[dayType][line.employmentType],
            )}`,
        ).join(" · ");

        return (
          <Fragment key={role}>
            <LedgerRow
              description={`${STAFF_ROLE_LABELS[role]} — ordinary wages`}
              sub={`${line.classificationLabel} · ${humanise(line.employmentType).toLowerCase()}`}
              formula={`${formatHours(line.hours)} × ${formatAud(line.baseHourlyRate, { decimals: 2 })}`}
              amount={formatAud(line.ordinaryWages)}
            />
            <LedgerRow
              indent
              description="+ penalty and casual loading"
              formula={multipliers}
              amount={formatAud(line.penaltyLoading)}
              note={`${formatAud(line.penaltyInclusive)} paid to staff`}
            />
            <LedgerRow
              indent
              description="+ superannuation"
              formula={`${formatFractionAsPercent(labour.superannuationRate)} of ${formatAud(line.penaltyInclusive)}`}
              amount={formatAud(line.superannuation)}
            />
            <LedgerRow
              indent
              description="+ on-costs"
              formula={`${formatFractionAsPercent(labour.onCostRate)} of ${formatAud(line.penaltyInclusive)} · workers compensation and payroll tax`}
              amount={formatAud(line.onCosts)}
            />
            <LedgerRow
              description={`${STAFF_ROLE_LABELS[role]} — total`}
              amount={formatAud(line.total)}
              weight="subtotal"
            />
          </Fragment>
        );
      })}
      <LedgerRow
        description="Labour"
        formula={formatHours(labour.hours)}
        amount={formatAud(labour.total)}
        note={`${formatPercent(labour.percentOfRevenueExGst)} of revenue`}
        weight="total"
      />
    </LedgerSection>
  );
}

function OverheadsSection({ working }: { working: ProfitAndLossWorking }) {
  const { overheads } = working;
  const card = overheads.cardFees;

  return (
    <LedgerSection title="Overheads" assumptionKeys={OVERHEAD_ASSUMPTIONS}>
      {OVERHEAD_KEYS.map((key) => (
        <LedgerRow
          key={key}
          description={OVERHEAD_LABELS[key]}
          amount={formatAud(overheads.fixed[key])}
        />
      ))}
      <LedgerRow description="Fixed overheads" amount={formatAud(overheads.fixedTotal)} weight="subtotal" />
      <LedgerRow
        description="Card fees"
        formula={`${formatPercent(card.cardFeePercent)} of the ${formatFractionAsPercent(card.cardShareOfSales)} of ${formatAud(card.revenueIncGst)} taken on card`}
        amount={formatAud(card.variable)}
        note={`${formatAud(card.cardRevenue)} tapped`}
      />
      <LedgerRow description="Overheads" amount={formatAud(overheads.total)} weight="total" />
    </LedgerSection>
  );
}

function OperatingProfitSection({ working }: { working: ProfitAndLossWorking }) {
  const profit = working.operatingProfit;
  return (
    <LedgerSection
      title="Operating profit"
      assumptionsNote="No further assumptions: this line is the four sections above, subtracted."
    >
      <LedgerRow
        description="Operating profit"
        formula={
          `Revenue ex GST ${formatAud(profit.revenueExGst)} ` +
          `${MINUS} cost of sales ${formatAud(profit.costOfSales)} ` +
          `${MINUS} labour ${formatAud(profit.labour)} ` +
          `${MINUS} overheads ${formatAud(profit.overheads)}`
        }
        amount={formatAud(profit.value)}
        note={`${formatPercent(profit.marginPercent)} margin`}
        weight="total"
      />
    </LedgerSection>
  );
}

/* ------------------------------------------------------------------ *
 * The card
 * ------------------------------------------------------------------ */

export interface WorkingLedgerProps {
  className?: string;
}

const PANEL_ID = "working-ledger-panel";

export function WorkingLedger({ className = "" }: WorkingLedgerProps) {
  const hydrated = useHydrated();
  const open = useSyncExternalStore(subscribe, readOpen, serverSnapshot);
  const [week, setWeek] = useState<"proposed" | "baseline">("proposed");

  const { baseline, proposed, proposedScenarioId } = useComparisonPair();
  const baselineName = useAppStore((state) => state.baseline.name);
  const proposedName = useAppStore((state) => {
    const id = state.selectedScenarioId;
    if (id === null || id === DRAFT_ID) return "Working draft";
    if (id === BASELINE_ID) return state.baseline.name;
    return state.scenarios.find((scenario) => scenario.id === id)?.name ?? "Working draft";
  });

  // There is only something to choose between while the draft actually differs
  // from the week the café trades today.
  const sameAsBaseline = isSameAsBaseline(baseline, proposed, proposedScenarioId);
  const showTabs = !sameAsBaseline && baseline !== undefined && proposed !== undefined;
  const shown: SimulationResult | undefined =
    showTabs && week === "baseline" ? baseline : proposed;

  const toggle = (
    <Button
      variant="secondary"
      size="sm"
      aria-expanded={open}
      aria-controls={PANEL_ID}
      onClick={() => writeOpen(!open)}
    >
      {open ? "Hide the working" : "Show the working"}
    </Button>
  );

  return (
    <Card
      className={className}
      eyebrow="The working"
      title="How the profit is calculated"
      actions={toggle}
    >
      {!open ? (
        <p className="text-[13px] leading-relaxed text-char" style={{ margin: 0 }}>
          Every line of the profit and loss, with the numbers it was made from and the dated
          assumption behind each step.
        </p>
      ) : (
        <div id={PANEL_ID} className="flex flex-col gap-8" aria-busy={!hydrated || !shown}>
          {showTabs ? (
            <Tabs
              size="sm"
              ariaLabel="Which week to show the working for"
              value={week}
              onChange={(id) => setWeek(id === "baseline" ? "baseline" : "proposed")}
              items={[
                { id: "proposed", label: proposedName },
                { id: "baseline", label: baselineName },
              ]}
            />
          ) : null}

          {!hydrated || !shown ? (
            <LedgerSkeleton />
          ) : (
            <>
              <RevenueSection working={shown.working} />
              <CostOfSalesSection working={shown.working} />
              <LabourSection working={shown.working} />
              <OverheadsSection working={shown.working} />
              <OperatingProfitSection working={shown.working} />

              <p className="text-[13px] leading-relaxed text-char" style={{ margin: 0 }}>
                Figures are the mean of <span className="num">{formatCount(shown.runs)}</span> seeded
                week{shown.runs === 1 ? "" : "s"} (seed <span className="num">{formatCount(shown.seed)}</span>
                ), each rounded to the dollar, so a column can differ from its total by a dollar or
                two.
              </p>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/** Holds the shape of the ledger while the first week is still running. */
function LedgerSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      {Array.from({ length: 3 }, (_, section) => (
        <div key={section} className="flex flex-col gap-2">
          <Skeleton width={140} height={14} />
          {Array.from({ length: 4 }, (_, row) => (
            <div key={row} className="flex items-baseline justify-between gap-4">
              <Skeleton width="55%" height={12} />
              <Skeleton width={72} height={12} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
