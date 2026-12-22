import { useQuery } from "@tanstack/react-query";

import { PasskeyListSchema } from "../gen/schemas.gen";
import { api } from "./api";

/** Registered passkeys and the gateway's approval mode (shared cache key). */
export function usePasskeys() {
  return useQuery({
    queryKey: ["passkeys"],
    queryFn: () => api("/passkeys", PasskeyListSchema),
    staleTime: 30_000,
  });
}
