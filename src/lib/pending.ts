import type { ApprovalList } from "@shcallaway/approvals-protocol";
import { useQuery } from "@tanstack/react-query";

import { api } from "./api";

export function usePending(enabled = true) {
  return useQuery({
    queryKey: ["requests", "pending"],
    queryFn: () => api<ApprovalList>("/requests?status=pending"),
    refetchInterval: 15_000,
    enabled,
  });
}
