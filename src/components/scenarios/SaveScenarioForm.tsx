"use client";

import { useId, useState } from "react";

import type { Scenario } from "@/lib/model/types";
import { BASELINE_ID, DRAFT_ID, MAX_SCENARIO_NAME_LENGTH } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { Button, Sheet, Toggle } from "@/components/ui";
import { useDraftChanges, useDraftSource } from "./scenarioHooks";

export interface SaveScenarioFormProps {
  /** Closes the sheet. The caller mounts this component only while it is open. */
  onClose: () => void;
  /** What is being saved; defaults to the working draft. */
  fromScenarioId?: string;
  /** Called with the saved scenario just before the sheet closes. */
  onSaved?: (scenario: Scenario) => void;
}

/**
 * Naming a candidate, or promoting one to "how the café trades now".
 *
 * Mounted only while open, so the fields start from the draft's own source every
 * time instead of being synced back into state by an effect. The only local
 * state is the uncommitted form: the moment `saveScenario` accepts it, the store
 * owns it.
 */
export function SaveScenarioForm({ onClose, fromScenarioId = DRAFT_ID, onSaved }: SaveScenarioFormProps) {
  const formId = useId();
  const saveScenario = useAppStore((state) => state.saveScenario);
  const { scenario: source, hasSource, sourceScenarioId } = useDraftSource();
  const changes = useDraftChanges();

  // "Overwrite" only makes sense for a saved candidate: the baseline has its own
  // toggle below, and an orphaned draft has nothing to overwrite.
  const overwritable = hasSource && sourceScenarioId !== BASELINE_ID ? source : undefined;

  const [name, setName] = useState(() => overwritable?.name ?? "");
  const [notes, setNotes] = useState(() => overwritable?.notes ?? "");
  const [setAsBaseline, setSetAsBaseline] = useState(false);
  const [overwrite, setOverwrite] = useState(overwritable !== undefined);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim();
  const tooLong = trimmed.length > MAX_SCENARIO_NAME_LENGTH;
  const canSave = trimmed.length > 0 && !tooLong;

  const submit = () => {
    if (!canSave) {
      setError("A scenario needs a name you will recognise next week.");
      return;
    }
    const result = saveScenario({
      name: trimmed,
      ...(notes.trim().length > 0 ? { notes: notes.trim() } : {}),
      fromScenarioId,
      setAsBaseline,
      ...(overwrite && overwritable ? { overwriteId: overwritable.id } : {}),
    });

    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    onSaved?.(result.data.scenario);
    onClose();
  };

  const actionLabel = setAsBaseline
    ? "Save as baseline"
    : overwrite && overwritable
      ? "Update scenario"
      : "Save scenario";

  return (
    <Sheet
      open
      onClose={onClose}
      title="Save this scenario"
      description={`Storing the working draft — ${changes.length} lever${
        changes.length === 1 ? "" : "s"
      } moved from ${source.name}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={!canSave}>
            {actionLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${formId}-name`} className="text-[14px] font-medium">
              Name
            </label>
            <span className="num text-[12px] text-char">
              {trimmed.length}/{MAX_SCENARIO_NAME_LENGTH}
            </span>
          </div>
          <input
            id={`${formId}-name`}
            className="input"
            value={name}
            maxLength={MAX_SCENARIO_NAME_LENGTH}
            autoComplete="off"
            required
            aria-invalid={error !== null || tooLong ? true : undefined}
            aria-describedby={`${formId}-name-hint`}
            placeholder="Longer Sunday, one more barista"
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
          <p id={`${formId}-name-hint`} className="text-[12px] text-char" style={{ margin: 0 }}>
            Name it after the decision, not the numbers.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${formId}-notes`} className="text-[14px] font-medium">
            Notes <span className="text-char">(optional)</span>
          </label>
          <textarea
            id={`${formId}-notes`}
            className="input"
            rows={3}
            value={notes}
            placeholder="Why you tried it, and what you would need to see to commit."
            onChange={(event) => setNotes(event.target.value)}
            style={{ resize: "vertical", lineHeight: 1.45 }}
          />
        </div>

        <div className="hairline-soft flex flex-col gap-5 pt-5">
          {overwritable ? (
            <Toggle
              label={`Overwrite "${overwritable.name}"`}
              hint={
                overwrite
                  ? "The scenario you loaded is updated in place; no copy is kept."
                  : "A new scenario is saved and the original is left as it was."
              }
              stateLabel={{ on: "Update", off: "New copy" }}
              checked={overwrite}
              disabled={setAsBaseline}
              onChange={(next) => {
                setOverwrite(next);
                setError(null);
              }}
            />
          ) : null}

          <Toggle
            label="Set as my baseline (current operation)"
            hint="The baseline is what every comparison measures against. Only move it once the café really trades this way."
            stateLabel={{ on: "Baseline", off: "Candidate" }}
            checked={setAsBaseline}
            onChange={(next) => {
              setSetAsBaseline(next);
              if (next) setOverwrite(false);
              setError(null);
            }}
          />

          {setAsBaseline ? (
            <p
              className="rounded-input px-4 py-3 text-[13px]"
              style={{
                border: "1.5px dashed var(--ink)",
                background:
                  "repeating-linear-gradient(135deg, transparent 0 5px, rgba(0,0,0,0.05) 5px 6px)",
              }}
            >
              This replaces <span className="font-medium">{source.name}</span> as the baseline, and
              every comparison from now on is measured against these levers. The baseline you have
              today is kept in the library as “(previous)”, so you can put it back.
            </p>
          ) : null}
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-input px-4 py-3 text-[13px] font-medium"
            style={{ border: "1.5px dashed var(--ink)" }}
          >
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
