import type {
  ApprovalBatch,
  ApprovalRequest,
} from "@shcallaway/approvals-protocol";
import type { Status } from "@shcallaway/gui";

export type RequestStatus = ApprovalRequest["status"] | ApprovalBatch["status"];

/**
 * A request or batch status as one of gui's five fixed statuses. gui owns the
 * words and shows nothing for `ok` (approved, done), so the app has no wording.
 */
const STATUS: Record<RequestStatus, Status> = {
  pending: "pending",
  approved: "ok",
  executing: "pending",
  running: "pending",
  done: "ok",
  partial: "attention",
  failed: "failing",
  denied: "off",
  expired: "off",
  skipped: "off",
  shadow: "off",
};

export function requestStatus(status: RequestStatus): Status {
  return STATUS[status];
}

/** "obsidian:vault_write_note" -> ["obsidian", "vault_write_note"] */
export function splitOperation(op: string): [string, string] {
  const i = op.indexOf(":");
  return i < 0 ? ["", op] : [op.slice(0, i), op.slice(i + 1)];
}

/** "Hermes (mcpgw_c1d7ae)" -> "Hermes": the id in brackets is an internal detail. */
export function requesterName(requestedBy: string): string {
  const name = requestedBy.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return name === "" ? requestedBy : name;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
