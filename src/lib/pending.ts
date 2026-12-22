import { useQuery } from "@tanstack/react-query";

import { ApprovalListSchema } from "../gen/schemas.gen";
import { api } from "./api";

export function usePending(enabled = true) {
  return useQuery({
    queryKey: ["requests", "pending"],
    queryFn: () => api("/requests?status=pending", ApprovalListSchema),
    refetchInterval: 15_000,
    enabled,
  });
}
