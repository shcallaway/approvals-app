import { StatusBadge } from "@shcallaway/gui";

import { type RequestStatus, requestStatus } from "../lib/format";

/** A request or batch status: gui's fixed badge, nothing else beside it. */
export function RequestState({ status }: { status: RequestStatus }) {
  return <StatusBadge status={requestStatus(status).tone} />;
}
