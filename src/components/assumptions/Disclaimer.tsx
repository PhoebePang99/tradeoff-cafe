"use client";

import {
  AU_ASSUMPTIONS,
  DECISION_SUPPORT_DISCLAIMER,
  awardName,
} from "@/lib/model/assumptions";
import { AssumptionsSheet } from "./AssumptionsSheet";
import { formatIsoDate } from "./formatAssumption";

export interface DisclaimerProps {
  className?: string;
}

/**
 * What this prototype is, and what it is not.
 *
 * The sentence is printed from `DECISION_SUPPORT_DISCLAIMER` rather than retyped,
 * so the model, the docs and the footer can never drift apart. It carries the
 * page's one route into the assumptions sheet, which is why the shell's footer
 * adds no second trigger of its own.
 */
export function Disclaimer({ className = "" }: DisclaimerProps) {
  const awardRate = AU_ASSUMPTIONS.awardLevel2HourlyRate;
  const wageReview = AU_ASSUMPTIONS.annualWageReviewIncrease;

  return (
    <div className={`flex flex-col gap-2 ${className}`.trim()}>
      <p style={{ margin: 0 }}>{DECISION_SUPPORT_DISCLAIMER}</p>
      <p style={{ margin: 0 }}>
        Wages are modelled on the {awardName()} at rates effective{" "}
        <span className="num">{formatIsoDate(awardRate.effectiveDate)}</span>, including the Annual
        Wage Review increase effective{" "}
        <span className="num">{formatIsoDate(wageReview.effectiveDate)}</span>. Confirm any figure
        against the Fair Work Ombudsman pay guide before you use it for payroll.
      </p>
      <p style={{ margin: 0 }}>
        <AssumptionsSheet triggerStyle="link" triggerLabel="Read every assumption and its date" />
      </p>
    </div>
  );
}
