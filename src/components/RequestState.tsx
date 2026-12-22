import { Badge, StatusBadge } from "@shcallaway/gui";

import { type RequestStatus, requestStatus } from "../lib/format";

/** gui's fixed status where one fits, otherwise a neutral badge with the word. */
export function RequestState({ status }: { status: RequestStatus }) {
  const { label, tone } = requestStatus(status);
  return tone === null ? (
    <Badge variant="outline">{label}</Badge>
  ) : (
    <StatusBadge status={tone} />
  );
}
