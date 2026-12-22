import type {
  ApprovalBatch,
  ApprovalRequest,
} from "@shcallaway/approvals-protocol";
import type { Status } from "@shcallaway/gui";

export type RequestStatus = ApprovalRequest["status"] | ApprovalBatch["status"];

/**
 * A request or batch status as gui's fixed status set plus the specific word.
 * The badge shows the set's label; the word ("Done", "Denied") goes in the
 * record's facts or meta line.
 */
const STATUS: Record<RequestStatus, { label: string; tone: Status }> = {
  pending: { label: "Pending", tone: "pending" },
  approved: { label: "Approved", tone: "ok" },
  executing: { label: "Running", tone: "pending" },
  running: { label: "Running", tone: "pending" },
  done: { label: "Done", tone: "ok" },
  partial: { label: "Partly done", tone: "attention" },
  failed: { label: "Failed", tone: "failing" },
  denied: { label: "Denied", tone: "off" },
  expired: { label: "Expired", tone: "off" },
  skipped: { label: "Skipped", tone: "off" },
  shadow: { label: "Shadow", tone: "off" },
};

export function requestStatus(status: RequestStatus): {
  label: string;
  tone: Status;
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
