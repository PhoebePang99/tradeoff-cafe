"use client";

import { useCallback, useState } from "react";

import type { DeepPartial, ParameterPath, ScenarioParameters } from "@/lib/model";
import type { OperationErrorCode, OperationResult, SetParametersData } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";

export interface LeverRejection {
  path: ParameterPath;
  reason: string;
  code: OperationErrorCode;
}

export type RejectionMap = Readonly<Record<string, LeverRejection>>;

export interface ParameterPatchApi {
  /** Reasons the store gave for the leaves it refused, keyed by path. */
  rejections: RejectionMap;
  /**
   * Sends one patch. `paths` are the leaves this edit was *about*: their old
   * refusals are cleared first, so a message never outlives the value it
   * described.
   */
  apply(
    patch: DeepPartial<ScenarioParameters>,
    paths: readonly ParameterPath[],
  ): OperationResult<SetParametersData>;
  dismiss(path: ParameterPath): void;
}

/**
 * The single write path out of the lever pane.
 *
 * `setParameters` judges every leaf on its own and hands back a sentence for
 * each one it refused (locked, out of bounds, would invert the trading day).
 * Those sentences are the whole point of the operation, so they are kept in
 * local UI state and shown under the field rather than thrown away — the store
 * holds no record of a refusal, because nothing about the café changed.
 */
export function useParameterPatch(): ParameterPatchApi {
  const setParameters = useAppStore((state) => state.setParameters);
  const [rejections, setRejections] = useState<RejectionMap>({});

  const apply = useCallback(
    (patch: DeepPartial<ScenarioParameters>, paths: readonly ParameterPath[]) => {
      const result = setParameters({ patch });

      setRejections((current) => {
        const next: Record<string, LeverRejection> = { ...current };
        for (const path of paths) delete next[path];

        if (result.ok) {
          for (const rejected of result.data.rejected) {
            next[rejected.path] = {
              path: rejected.path,
              reason: rejected.reason,
              code: rejected.code,
            };
          }
        } else {
          // A malformed patch is refused as a block; every leaf the caller was
          // trying to move carries the same explanation.
          for (const path of paths) {
            next[path] = { path, reason: result.error.message, code: result.error.code };
          }
        }
        return next;
      });

      return result;
    },
    [setParameters],
  );

  const dismiss = useCallback((path: ParameterPath) => {
    setRejections((current) => {
      if (!(path in current)) return current;
      const next = { ...current };
      delete next[path];
      return next;
    });
  }, []);

  return { rejections, apply, dismiss };
}
