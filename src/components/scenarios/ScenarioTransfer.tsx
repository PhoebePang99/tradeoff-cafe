"use client";

import { useId, useMemo, useState } from "react";

import type { DeepPartial, ScenarioParameters } from "@/lib/model/types";
import { DRAFT_ID, MAX_SCENARIO_NAME_LENGTH, isScenarioParametersShape } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { useScenarios } from "@/store/selectors";
import { Button, Sheet, Tabs } from "@/components/ui";

/** One scenario as it travels between two browsers. Levers only — no results. */
interface TransferScenario {
  name: string;
  notes?: string;
  params: DeepPartial<ScenarioParameters>;
}

interface TransferPayload {
  app: "tradeoff-cafe";
  kind: "scenarios";
  version: 1;
  exportedAt: string;
  scenarios: TransferScenario[];
}

type ParseResult =
  | { ok: true; scenarios: TransferScenario[] }
  | { ok: false; message: string };

const PARAM_KEYS = ["prices", "hours", "roster", "prep"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Shape-checks the paste and no more. Every individual lever is judged by
 * `setParameters`, which already refuses unknown paths, wrong types and
 * out-of-bounds values with a sentence each — repeating that here would be a
 * second opinion nobody asked for.
 */
function parsePayload(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, message: "That is not valid JSON. Paste the whole block, brackets included." };
  }

  const list = Array.isArray(parsed) ? parsed : isRecord(parsed) ? parsed.scenarios : undefined;
  if (!Array.isArray(list)) {
    return {
      ok: false,
      message: 'Expected an object with a "scenarios" array, or an array of scenarios.',
    };
  }
  if (list.length === 0) return { ok: false, message: "There are no scenarios in that block." };

  const scenarios: TransferScenario[] = [];
  for (const [index, entry] of list.entries()) {
    const position = `Scenario ${index + 1}`;
    if (!isRecord(entry)) return { ok: false, message: `${position} is not an object.` };

    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (name.length === 0) return { ok: false, message: `${position} has no name.` };
    if (name.length > MAX_SCENARIO_NAME_LENGTH) {
      return {
        ok: false,
        message: `${position}'s name is longer than ${MAX_SCENARIO_NAME_LENGTH} characters.`,
      };
    }

    const params = entry.params;
    if (!isRecord(params) || !PARAM_KEYS.some((key) => isRecord(params[key]))) {
      return {
        ok: false,
        message: `${position} ("${name}") has no prices, hours, roster or prep to apply.`,
      };
    }

    scenarios.push({
      name,
      ...(typeof entry.notes === "string" && entry.notes.trim().length > 0
        ? { notes: entry.notes.trim() }
        : {}),
      params: params as DeepPartial<ScenarioParameters>,
    });
  }

  return { ok: true, scenarios };
}

export interface ScenarioTransferProps {
  onClose: () => void;
}

/**
 * Sharing scenarios as text.
 *
 * A textarea and the clipboard rather than a file download: nothing here leaves
 * the browser, there is no server to upload to, and a block of JSON can be
 * pasted into a message to a business partner or an accountant as it stands.
 */
export function ScenarioTransfer({ onClose }: ScenarioTransferProps) {
  const fieldId = useId();
  const baseline = useAppStore((state) => state.baseline);
  const scenarios = useScenarios();
  const draftDirty = useAppStore((state) => state.draft.dirty);
  const setParameters = useAppStore((state) => state.setParameters);
  const saveScenario = useAppStore((state) => state.saveScenario);

  const [tab, setTab] = useState<"export" | "import">("export");
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<string[] | null>(null);

  const exported = useMemo(() => {
    const payload: TransferPayload = {
      app: "tradeoff-cafe",
      kind: "scenarios",
      version: 1,
      exportedAt: new Date().toISOString(),
      scenarios: [baseline, ...scenarios].map((scenario) => ({
        name: scenario.name,
        ...(scenario.notes ? { notes: scenario.notes } : {}),
        params: scenario.params,
      })),
    };
    return JSON.stringify(payload, null, 2);
  }, [baseline, scenarios]);

  const copy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      setCopyStatus("This browser will not let a page copy for you — select the text and copy it.");
      return;
    }
    navigator.clipboard.writeText(exported).then(
      () => setCopyStatus(`Copied ${scenarios.length + 1} scenarios to the clipboard.`),
      () => setCopyStatus("The copy was refused — select the text and copy it manually."),
    );
  };

  const runImport = () => {
    const parsed = parsePayload(pasted);
    if (!parsed.ok) {
      setImportError(parsed.message);
      setImportReport(null);
      return;
    }

    const report: string[] = [];
    for (const scenario of parsed.scenarios) {
      // A complete set of levers is saved as a scenario outright, so importing
      // somebody else's week never disturbs the draft you are working on.
      if (isScenarioParametersShape(scenario.params)) {
        const created = saveScenario({
          name: scenario.name,
          ...(scenario.notes ? { notes: scenario.notes } : {}),
          params: scenario.params,
        });
        report.push(
          created.ok
            ? `"${created.data.scenario.name}" — imported.`
            : `"${scenario.name}" — not imported: ${created.error.message}`,
        );
        continue;
      }

      // A partial block — somebody's prices alone — has nothing to be a scenario
      // on its own, so it lands in the working draft first and is saved from
      // there, with the draft's other levers filling the gaps.
      const applied = setParameters({ scenarioId: DRAFT_ID, patch: scenario.params });
      if (!applied.ok) {
        report.push(`"${scenario.name}" — not imported: ${applied.error.message}`);
        continue;
      }
      const saved = saveScenario({
        name: scenario.name,
        ...(scenario.notes ? { notes: scenario.notes } : {}),
        fromScenarioId: DRAFT_ID,
      });
      if (!saved.ok) {
        report.push(`"${scenario.name}" — not saved: ${saved.error.message}`);
        continue;
      }
      const rejected = applied.data.rejected.length;
      report.push(
        rejected === 0
          ? `"${saved.data.scenario.name}" — imported.`
          : `"${saved.data.scenario.name}" — imported, ${rejected} lever${
              rejected === 1 ? "" : "s"
            } refused (locked or out of bounds).`,
      );
    }

    setImportError(null);
    setImportReport(report);
    setPasted("");
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Export and import"
      description="Scenarios travel as plain JSON: levers, names and notes, never results."
      width={560}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <Tabs
          ariaLabel="Export or import"
          value={tab}
          onChange={(id) => setTab(id === "import" ? "import" : "export")}
          items={[
            { id: "export", label: "Export" },
            { id: "import", label: "Import" },
          ]}
        />

        {tab === "export" ? (
          <div className="flex flex-col gap-3">
            <label htmlFor={`${fieldId}-export`} className="text-[14px] font-medium">
              Your baseline and {scenarios.length} saved scenario{scenarios.length === 1 ? "" : "s"}
            </label>
            <textarea
              id={`${fieldId}-export`}
              readOnly
              className="input num"
              rows={12}
              value={exported}
              onFocus={(event) => event.target.select()}
              style={{ fontSize: 12, lineHeight: 1.5, resize: "vertical" }}
            />
            <div className="flex items-center gap-3">
              <Button variant="secondary" size="sm" onClick={copy}>
                Copy JSON
              </Button>
              <span role="status" className="text-[13px] text-char">
                {copyStatus}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label htmlFor={`${fieldId}-import`} className="text-[14px] font-medium">
              Paste a scenario block
            </label>
            <textarea
              id={`${fieldId}-import`}
              className="input num"
              rows={10}
              value={pasted}
              placeholder='{ "scenarios": [ { "name": "...", "params": { ... } } ] }'
              aria-invalid={importError !== null ? true : undefined}
              aria-describedby={`${fieldId}-import-note`}
              onChange={(event) => {
                setPasted(event.target.value);
                setImportError(null);
              }}
              style={{ fontSize: 12, lineHeight: 1.5, resize: "vertical" }}
            />
            <p id={`${fieldId}-import-note`} className="text-[13px] text-char" style={{ margin: 0 }}>
              Each scenario is saved to your library under its own name. A complete set of levers is
              saved directly and leaves your working draft
              {draftDirty ? " — unsaved changes and all — " : " "}
              exactly as it is; a partial block (somebody&rsquo;s prices alone) is filled in from the
              draft first, so the draft would then show it. Nothing is ever imported over your
              baseline.
            </p>

            <div>
              <Button
                variant="secondary"
                size="sm"
                disabled={pasted.trim().length === 0}
                onClick={runImport}
              >
                Import scenarios
              </Button>
            </div>

            {importError ? (
              <p
                role="alert"
                className="rounded-input px-4 py-3 text-[13px] font-medium"
                style={{ border: "1.5px dashed var(--ink)" }}
              >
                {importError}
              </p>
            ) : null}

            {importReport ? (
              <ul role="status" className="flex flex-col gap-1.5 text-[13px]">
                {importReport.map((line) => (
                  <li key={line} className="hairline-soft pt-1.5">
                    {line}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    </Sheet>
  );
}
