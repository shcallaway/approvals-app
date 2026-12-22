import type {
  ApprovalBatch,
  ApprovalRequest,
} from "@shcallaway/approvals-protocol";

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

type Status = ApprovalRequest["status"] | ApprovalBatch["status"];
type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

const STATUS = {
  pending: ["Pending", "default"],
  approved: ["Approved", "secondary"],
  executing: ["Running", "secondary"],
  running: ["Running", "secondary"],
  done: ["Done", "outline"],
  partial: ["Partly done", "secondary"],
  failed: ["Failed", "destructive"],
  denied: ["Denied", "outline"],
  expired: ["Expired", "outline"],
  skipped: ["Skipped", "outline"],
  shadow: ["Shadow", "outline"],
} satisfies Record<Status, [string, BadgeVariant]>;
const STATUS_BY_NAME: ReadonlyMap<string, [string, BadgeVariant]> = new Map(
  Object.entries(STATUS),
);

/** Label and gui `Badge` variant for a request or batch status. */
export function statusBadge(status: Status): [string, BadgeVariant] {
  return STATUS_BY_NAME.get(status) ?? [status, "outline"];
}

/** "obsidian:vault_write_note" -> ["obsidian", "vault_write_note"] */
export function splitOperation(op: string): [string, string] {
  const i = op.indexOf(":");
  return i < 0 ? ["", op] : [op.slice(0, i), op.slice(i + 1)];
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
