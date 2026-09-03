"use client";

import { useState } from "react";

import { AppShell, SectionHeader, TopNav } from "@/components/layout";
import {
  Button,
  Card,
  Delta,
  EmptyState,
  InlineConfirm,
  NumberField,
  Sheet,
  Skeleton,
  SkeletonStat,
  SkeletonText,
  Stat,
  Stepper,
  Tabs,
  Toggle,
  Tooltip,
} from "@/components/ui";
import {
  formatAud,
  formatCount,
  formatFractionAsPercent,
  formatMinutes,
  formatTimeRange,
} from "@/lib/format";

/**
 * Visual QA gallery for the UI kit. It uses invented numbers on purpose: the kit
 * must not import the domain model, so nothing here is a café figure.
 */
export default function UiKitPage() {
  const [price, setPrice] = useState(5.5);
  const [prep, setPrep] = useState(1.1);
  const [baristas, setBaristas] = useState(2);
  const [open, setOpen] = useState(true);
  const [locked, setLocked] = useState(false);
  const [tab, setTab] = useState("weekday");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleted, setDeleted] = useState(false);

  return (
    <AppShell
      nav={
        <TopNav
          tagline="UI kit"
          center={<span className="tag tag-soft">Gallery route — not part of the product flow</span>}
          actions={
            <>
              <Button variant="secondary" size="md" onClick={() => setSheetOpen(true)}>
                Open sheet
              </Button>
              <Button variant="primary" size="md" onClick={() => setLoading((v) => !v)}>
                Toggle loading
              </Button>
            </>
          }
        />
      }
      above={
        <SectionHeader
          eyebrow="Design system"
          title="Every primitive, every state"
          description="Cream canvas, white cards with hairline ink borders, pill buttons and one marigold action per surface. Good and bad are carried by glyphs, weight and borders — there is no green or red anywhere in this page."
        />
      }
      left={
        <>
          <Card eyebrow="Buttons" title="Variants and sizes">
            <div className="flex flex-col gap-4">
              {(["primary", "secondary", "ink", "ghost"] as const).map((variant) => (
                <div key={variant} className="flex flex-wrap items-center gap-2">
                  <span className="caption w-20">{variant}</span>
                  <Button variant={variant} size="sm">
                    Small
                  </Button>
                  <Button variant={variant} size="md">
                    Medium
                  </Button>
                  <Button variant={variant} size="lg">
                    Large
                  </Button>
                  <Button variant={variant} size="md" disabled>
                    Disabled
                  </Button>
                  <Button variant={variant} size="md" loading={loading}>
                    {loading ? "Running" : "Idle"}
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <span className="caption w-20">icon</span>
                <Button variant="secondary" icon={<span>↺</span>}>
                  Reset week
                </Button>
                <Button variant="ink" icon={<span>→</span>} iconPosition="end">
                  Next
                </Button>
              </div>
            </div>
          </Card>

          <Card eyebrow="Number field" title="Levers">
            <div className="flex flex-col gap-5">
              <NumberField
                label="Coffee price"
                value={price}
                onChange={setPrice}
                min={3}
                max={9}
                step={0.1}
                decimals={2}
                prefix="$"
                baselineValue={5.2}
                baselineHint={`now ${formatAud(5.2, { decimals: 2 })}`}
                onReset={() => setPrice(5.2)}
              />
              <NumberField
                label="Food prep level"
                value={prep}
                onChange={setPrep}
                min={0.5}
                max={1.5}
                step={0.05}
                decimals={2}
                suffix="×"
                baselineValue={1}
                baselineHint="now 1.00× of forecast"
                onReset={() => setPrep(1)}
              />
              <NumberField
                label="Rejected value"
                value={12}
                onChange={() => undefined}
                min={0}
                max={20}
                step={1}
                error="Above the ceiling this lever allows."
              />
              <NumberField
                label="Locked lever"
                value={4}
                onChange={() => undefined}
                min={0}
                max={9}
                step={1}
                disabled
                baselineHint="locked by the owner"
              />
            </div>
          </Card>

          <Card eyebrow="Roster" title="Steppers and toggles">
            <div className="grid grid-cols-3 gap-3">
              {["Morning", "Lunch", "Afternoon"].map((part) => (
                <Stepper
                  key={part}
                  label={`Baristas, ${part.toLowerCase()}`}
                  showLabel
                  value={part === "Morning" ? baristas : 1}
                  onChange={part === "Morning" ? setBaristas : () => undefined}
                  min={0}
                  max={6}
                  baselineValue={part === "Morning" ? 2 : 1}
                />
              ))}
            </div>

            <div className="mt-6 flex flex-col gap-4">
              <Toggle label="Sunday trading" checked={open} onChange={setOpen} hint="Penalty rates apply." />
              <Toggle
                label="Coffee price"
                variant="lock"
                checked={locked}
                onChange={setLocked}
                hint="An agent cannot change a locked lever."
              />
              <Toggle label="Small switch" checked size="sm" onChange={() => undefined} disabled />
            </div>
          </Card>

          <Card eyebrow="Confirmation" title="Consequential actions">
            <div className="flex flex-wrap items-center gap-3">
              {deleted ? (
                <span className="tag">Deleted</span>
              ) : (
                <InlineConfirm label="Delete scenario" onConfirm={() => setDeleted(true)} />
              )}
              <InlineConfirm
                label="Set as baseline"
                variant="ink"
                question="Replace the baseline?"
                onConfirm={() => undefined}
              />
              <Tooltip content="Assumption: casual loading 25%, effective 1 July 2025.">
                <button
                  type="button"
                  className="tag tag-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  Why this figure?
                </button>
              </Tooltip>
            </div>
          </Card>
        </>
      }
      right={
        <>
          <Card eyebrow="Metrics" title="Stat and Delta">
            <div className="grid gap-8 sm:grid-cols-2">
              <Stat
                label="Weekly operating profit"
                value={formatAud(4820)}
                emphasis="accent"
                delta={{ value: 615, unit: "aud", sense: "higher", suffix: "vs baseline" }}
                footnote="Mean of 20 seeded runs."
              />
              <Stat
                label="Average wait"
                value={formatMinutes(3.4)}
                delta={{ value: 0.9, unit: "minutes", sense: "lower", suffix: "vs baseline" }}
                footnote="Across all open dayparts."
              />
            </div>

            <div className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
              <Stat compact label="Customers served" value={formatCount(1842)} delta={{ value: -37, unit: "count", sense: "higher" }} />
              <Stat compact label="Customers lost" value={formatCount(96)} delta={{ value: 12, unit: "count", sense: "lower" }} />
              <Stat compact label="Labour" value={formatFractionAsPercent(0.324)} delta={{ value: -1.4, unit: "points", sense: "lower" }} />
              <Stat compact label="Waste" value={formatFractionAsPercent(0.061)} delta={{ value: 0, unit: "points", sense: "lower" }} />
            </div>

            <div className="hairline-soft mt-8 flex flex-wrap items-center gap-2 pt-5">
              <Delta value={615} unit="aud" sense="higher" suffix="profit" />
              <Delta value={-0.9} unit="minutes" sense="lower" suffix="wait" />
              <Delta value={0} unit="aud" />
              <Delta value={2.5} unit="points" sense="lower" size="sm" />
              <Delta value={-0.3} unit="price" sense="higher" size="sm" />
            </div>
          </Card>

          <Card eyebrow="Navigation" title="Tabs">
            <div className="flex flex-col gap-4">
              <Tabs
                ariaLabel="Day type"
                value={tab}
                onChange={setTab}
                items={[
                  { id: "weekday", label: "Weekday ×5" },
                  { id: "saturday", label: "Saturday" },
                  { id: "sunday", label: "Sunday" },
                  { id: "closed", label: "Public holiday", disabled: true },
                ]}
              />
              <Tabs
                ariaLabel="View"
                size="sm"
                stretch
                value={tab === "weekday" ? "demand" : "queue"}
                onChange={() => undefined}
                items={[
                  { id: "demand", label: "Demand" },
                  { id: "queue", label: "Queue" },
                  { id: "staffing", label: "Staffing" },
                ]}
              />
              <p className="text-[14px] text-char">
                Showing <span className="num">{tab}</span>, {formatTimeRange(6.5, 15)}.
              </p>
            </div>
          </Card>

          <Card eyebrow="Surfaces" title="Card variants" padding="lg">
            <div className="flex flex-col gap-4">
              <Card variant="warm" padding="md" title="Warm">
                <p className="text-[14px]">Belongs to the page rather than floating on it.</p>
              </Card>
              <Card variant="ink" padding="md" title="Ink">
                <p className="text-[14px]">Reversed block for a summary or a footer.</p>
              </Card>
            </div>
          </Card>

          <Card eyebrow="States" title="Empty, loading">
            <div className="flex flex-col gap-6">
              <EmptyState
                title="No saved scenarios yet"
                description="Adjust a lever, run the week, then save the result as a named candidate."
                mark="▤"
                action={<Button variant="primary">Run the week</Button>}
              />
              <div aria-busy="true" className="grid gap-6 sm:grid-cols-2">
                <SkeletonStat />
                <SkeletonStat />
              </div>
              <SkeletonText lines={3} />
              <div className="flex items-center gap-2">
                <Skeleton width={96} height={30} radius="pill" />
                <Skeleton width={140} height={30} radius="pill" />
              </div>
            </div>
          </Card>
        </>
      }
      below={
        <SectionHeader
          rule
          level={3}
          eyebrow="Type scale"
          title="Slab headings, DM Sans body, DM Mono numerals"
          description="Numerals are always mono so columns align: $1,234 / 3.4 min / 82% / 6:30 am."
        />
      }
      footer={
        <p>
          Decision support only. Not payroll, tax, legal or financial advice. Australian employment
          and tax values are dated assumptions you can inspect and change.
        </p>
      }
    >
      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Assumptions"
        description="Every Australian value used by the model, with its effective date and source."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSheetOpen(false)}>
              Close
            </Button>
            <Button variant="primary" onClick={() => setSheetOpen(false)}>
              Got it
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-[14px]">
            Escape closes this drawer, Tab cycles inside it, and focus returns to the button that
            opened it.
          </p>
          <NumberField
            label="Runs per simulation"
            value={20}
            onChange={() => undefined}
            min={1}
            max={200}
            step={1}
          />
          <EmptyState compact title="Nothing else in here yet" mark="—" />
        </div>
      </Sheet>
    </AppShell>
  );
}
