import type {
  ApprovalBatch,
  ApprovalRequest,
} from "@shcallaway/approvals-protocol";
import type { Status } from "@shcallaway/gui";

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

export function relative(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") return "";
  const diff = new Date(iso).getTime() - Date.now();
  for (const [unit, ms] of UNITS)
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  return diff >= 0 ? "in under a minute" : "just now";
}

export function absolute(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") return "";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type RequestStatus = ApprovalRequest["status"] | ApprovalBatch["status"];

/** Words for a request or batch status; `tone` is set only where gui's fixed status set has a match. */
const STATUS: Record<RequestStatus, { label: string; tone: Status | null }> = {
  pending: { label: "Pending", tone: "pending" },
  approved: { label: "Approved", tone: null },
  executing: { label: "Running", tone: null },
  running: { label: "Running", tone: null },
  done: { label: "Done", tone: null },
  partial: { label: "Partly done", tone: "attention" },
  failed: { label: "Failed", tone: "failing" },
  denied: { label: "Denied", tone: null },
  expired: { label: "Expired", tone: null },
  skipped: { label: "Skipped", tone: null },
  shadow: { label: "Shadow", tone: null },
};

export function requestStatus(status: RequestStatus): {
  label: string;
  tone: Status | null;
} {
  return STATUS[status];
}

/** "obsidian:vault_write_note" -> ["obsidian", "vault_write_note"] */
export function splitOperation(op: string): [string, string] {
  const i = op.indexOf(":");
  return i < 0 ? ["", op] : [op.slice(0, i), op.slice(i + 1)];
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
