"use client";

import { useId, useState } from "react";

import { Button, Card, NumberField, Toggle } from "@/components/ui";
import {
  formatAud,
  formatFractionAsPercent,
  formatMinutes,
  formatPercent,
} from "@/lib/format";
import { DAY_TYPES, DAY_TYPE_LABELS } from "@/lib/model";
import { DEFAULT_OWNER_CONSTRAINTS } from "@/lib/operations";
import type { DayType, OwnerConstraints } from "@/lib/model";
import { useAppStore } from "@/store/appStore";

import { LeverNote } from "./LeverNote";
import { ResetLink } from "./ResetLink";

type NumericConstraintKey =
  | "maxAverageWaitMinutes"
  | "maxCustomersLostPercent"
  | "maxLabourPercentOfRevenue"
  | "maxWastePercentOfCostOfSales"
  | "maxStaffUtilisation"
  | "minWeeklyOperatingProfit";

interface ConstraintFieldSpec {
  key: NumericConstraintKey;
  label: string;
  help: string;
  /** Bounds in the units the field *shows*. */
  min: number;
  max: number;
  step: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Stored value × scale = the number on screen. Utilisation is stored 0–1. */
  scale: number;
  /** Where the field starts when the owner switches the limit on, in stored units. */
  fallback: number;
  /** Reads the stored value back as a sentence fragment for the collapsed summary. */
  summarise: (value: number) => string;
}

const FIELDS: readonly ConstraintFieldSpec[] = [
  {
    key: "maxAverageWaitMinutes",
    label: "Longest average wait",
    help: "Flagged when the week's average queue is slower than this.",
    min: 1,
    max: 30,
    step: 0.5,
    decimals: 1,
    suffix: "min",
    scale: 1,
    fallback: 6,
    summarise: (value) => `wait ≤ ${formatMinutes(value)}`,
  },
  {
    key: "maxCustomersLostPercent",
    label: "Customers turned away",
    help: "People who balk at the queue or arrive after the doors shut.",
    min: 0,
    max: 50,
    step: 1,
    decimals: 0,
    suffix: "%",
    scale: 1,
    fallback: 8,
    summarise: (value) => `lost ≤ ${formatPercent(value, 0)}`,
  },
  {
    key: "maxLabourPercentOfRevenue",
    label: "Labour share of revenue",
    help: "Wages, loading, super and on-costs against revenue ex GST.",
    min: 10,
    max: 80,
    step: 1,
    decimals: 0,
    suffix: "%",
    scale: 1,
    fallback: 42,
    summarise: (value) => `labour ≤ ${formatPercent(value, 0)}`,
  },
  {
    key: "maxWastePercentOfCostOfSales",
    label: "Waste share of cost of sales",
    help: "What you prepared, did not sell, and wrote off.",
    min: 0,
    max: 40,
    step: 1,
    decimals: 0,
    suffix: "%",
    scale: 1,
    fallback: 12,
    summarise: (value) => `waste ≤ ${formatPercent(value, 0)}`,
  },
  {
    key: "maxStaffUtilisation",
    label: "Busiest anyone should be",
    help: "The share of a shift spent serving. Above this, nobody gets a breather.",
    min: 50,
    max: 100,
    step: 5,
    decimals: 0,
    suffix: "%",
    scale: 100,
    fallback: 0.9,
    summarise: (value) => `utilisation ≤ ${formatFractionAsPercent(value)}`,
  },
  {
    key: "minWeeklyOperatingProfit",
    label: "Weekly operating profit floor",
    help: "The least the week may leave you after every cost.",
    min: 0,
    max: 20000,
    step: 50,
    decimals: 0,
    prefix: "$",
    scale: 1,
    fallback: 800,
    summarise: (value) => `profit ≥ ${formatAud(value)}`,
  },
];

function ConstraintField({
  spec,
  value,
  onChange,
}: {
  spec: ConstraintFieldSpec;
  value: number | undefined;
  onChange: (next: number | undefined) => void;
}) {
  if (value === undefined) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="min-w-0">
          <span className="block text-[14px] font-medium">{spec.label}</span>
          <span className="caption" style={{ margin: 0 }}>
            no limit set
          </span>
        </span>
        <Button variant="secondary" size="sm" onClick={() => onChange(spec.fallback)}>
          Set a limit
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <NumberField
        label={spec.label}
        value={Number((value * spec.scale).toFixed(2))}
        onChange={(next) => onChange(Number((next / spec.scale).toFixed(4)))}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        decimals={spec.decimals}
        prefix={spec.prefix}
        suffix={spec.suffix}
        baselineHint={spec.help}
      />
      <ResetLink
        target={spec.label}
        label="Remove this limit"
        ariaLabel={`Remove the ${spec.label.toLowerCase()} limit`}
        onClick={() => onChange(undefined)}
        className="self-start"
      />
    </div>
  );
}

export interface NonNegotiablesEditorProps {
  /** Open on first render. Collapsed by default: these are set once, not tuned. */
  defaultOpen?: boolean;
  className?: string;
}

export function NonNegotiablesEditor({
  defaultOpen = false,
  className,
}: NonNegotiablesEditorProps) {
  const constraints = useAppStore((state) => state.ownerConstraints);
  const setOwnerConstraints = useAppStore((state) => state.setOwnerConstraints);
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  const update = (key: NumericConstraintKey, next: number | undefined) => {
    const draft: OwnerConstraints = { ...constraints };
    if (next === undefined) delete draft[key];
    else draft[key] = next;
    setOwnerConstraints(draft);
  };

  const setMustOpen = (day: DayType, required: boolean) => {
    const wanted = new Set(constraints.mustOpen ?? []);
    if (required) wanted.add(day);
    else wanted.delete(day);
    const list = DAY_TYPES.filter((candidate) => wanted.has(candidate));
    const draft: OwnerConstraints = { ...constraints };
    if (list.length === 0) delete draft.mustOpen;
    else draft.mustOpen = list;
    setOwnerConstraints(draft);
  };

  const restore = () => {
    setOwnerConstraints({
      ...DEFAULT_OWNER_CONSTRAINTS,
      mustOpen: [...(DEFAULT_OWNER_CONSTRAINTS.mustOpen ?? [])],
    });
  };

  const summary = [
    ...FIELDS.flatMap((spec) => {
      const value = constraints[spec.key];
      return value === undefined ? [] : [spec.summarise(value)];
    }),
    ...(constraints.mustOpen ?? []).map(
      (day) => `open ${DAY_TYPE_LABELS[day].toLowerCase()}`,
    ),
  ];

  return (
    <Card
      eyebrow="Owner's non-negotiables"
      title="Limits every scenario is checked against"
      className={className}
      actions={
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? "Hide" : "Show"}
        </Button>
      }
    >
      {open ? (
        <div id={panelId} className="flex flex-col gap-6">
          <LeverNote>
            These never stop a run. They decide what the results flag, so you can see the moment a
            scenario asks you to break your own rules.
          </LeverNote>

          {FIELDS.map((spec) => (
            <ConstraintField
              key={spec.key}
              spec={spec}
              value={constraints[spec.key]}
              onChange={(next) => update(spec.key, next)}
            />
          ))}

          <div className="hairline-soft flex flex-col gap-3 pt-5">
            <p className="caption" style={{ margin: 0 }}>
              Days the café must open
            </p>
            {DAY_TYPES.map((day) => (
              <Toggle
                key={day}
                size="sm"
                label={`Must open ${DAY_TYPE_LABELS[day].toLowerCase()}`}
                stateLabel={{ on: "Required", off: "Optional" }}
                checked={(constraints.mustOpen ?? []).includes(day)}
                onChange={(next) => setMustOpen(day, next)}
              />
            ))}
          </div>

          <div className="hairline-soft pt-5">
            <Button variant="secondary" size="sm" onClick={restore}>
              Restore the starting limits
            </Button>
          </div>
        </div>
      ) : (
        <div id={panelId} className="flex flex-wrap gap-1.5">
          {summary.length === 0 ? (
            <span className="caption" style={{ margin: 0 }}>
              No limits set — nothing will be flagged.
            </span>
          ) : (
            summary.map((entry) => (
              <span key={entry} className="tag tag-soft num" style={{ fontSize: 12 }}>
                {entry}
              </span>
            ))
          )}
        </div>
      )}
    </Card>
  );
}
