import { useQuery } from "@tanstack/react-query";

import type { ApprovalPolicy } from "../components/PolicyForm";
import { ASKS } from "../components/PolicyForm";
import type { PinsServer } from "../gen/api.gen";
import { PolicyListSchema } from "../gen/schemas.gen";
import { api } from "./api";
import { plural } from "./format";
import { usePins } from "./pins";

const POLICIES_KEY = ["policies"] as const;

export function usePolicies() {
  return useQuery({
    queryKey: POLICIES_KEY,
    queryFn: () => api("/policies", PolicyListSchema),
  });
}

interface ServerEntry {
  slug: string;
  policy: ApprovalPolicy | undefined;
  pins: PinsServer | undefined;
}

/** Every server the app knows: those with a policy and those whose tools can be pinned. */
export function useServers() {
  const policies = usePolicies();
  const pins = usePins();
  const bySlug = new Map<string, ServerEntry>();
  for (const { slug, policy } of policies.data?.policies ?? [])
    bySlug.set(slug, { slug, policy, pins: undefined });
  for (const pin of pins.data?.servers ?? [])
    bySlug.set(pin.slug, {
      slug: pin.slug,
      policy: bySlug.get(pin.slug)?.policy,
      pins: pin,
    });
  return {
    servers: [...bySlug.values()].toSorted((a, b) =>
      a.slug.localeCompare(b.slug),
    ),
    isPending: policies.isPending || pins.isPending,
    isError: policies.isError,
    refetch: () => {
      void policies.refetch();
      void pins.refetch();
    },
  };
}

/** "Asks for writes · 3 tools always ask · passkey". */
export function serverSummary(server: ServerEntry): string {
  const { policy, pins } = server;
  const parts: string[] = [];
  if (pins?.strong === true) {
    parts.push("Every tool asks");
  } else {
    parts.push(policy === undefined ? "No policy" : ASKS[policy.default]);
    const pinned = pins?.pinned_count ?? policy?.pinned.length ?? 0;
    if (pinned > 0) parts.push(`${plural(pinned, "tool")} always ask`);
  }
  if (
    pins?.strong === true ||
    (policy?.strength === "strong" && policy.default !== "none")
  )
    parts.push("passkey");
  return parts.join(" · ");
}
