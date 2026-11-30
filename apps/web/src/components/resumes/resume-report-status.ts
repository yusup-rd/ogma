import type { ReportDiagnostic } from "@ogma/contracts/resume-report";
import { LuCircleCheck, LuCircleAlert, LuInfo, LuMinus } from "react-icons/lu";
export const stateLabels: Record<ReportDiagnostic["state"], string> = {
  good: "Good",
  "needs-attention": "Needs attention",
  advisory: "Writing tip",
  "not-assessed": "Not assessed",
};
export const stateColors: Record<ReportDiagnostic["state"], string> = {
  good: "text-success",
  "needs-attention": "text-warning",
  advisory: "text-status-muted",
  "not-assessed": "text-status-muted",
};
export const stateSurfaces: Record<ReportDiagnostic["state"], string> = {
  good: "aria-current:bg-success-soft",
  "needs-attention": "aria-current:bg-warning-soft",
  advisory: "aria-current:bg-status-muted-soft",
  "not-assessed": "aria-current:bg-status-muted-soft",
};
export const diagnosticLabel = (check: ReportDiagnostic) =>
  check.state === "needs-attention" && check.rating === 4
    ? "Could improve"
    : stateLabels[check.state];
export const stateIcons = {
  good: LuCircleCheck,
  "needs-attention": LuCircleAlert,
  advisory: LuInfo,
  "not-assessed": LuMinus,
};
