import { StatusBadge } from "@shcallaway/gui";

import { type RequestStatus, requestStatus } from "../lib/format";

/** A request or batch status: one badge with the app's word, shown once. */
export function RequestState({ status }: { status: RequestStatus }) {
  return <StatusBadge status={requestStatus(status)} />;
}
