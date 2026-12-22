import {
  ActionMessage,
  Button,
  EmptyState,
  ListPage,
  SettingsPage,
  SettingsSection,
  useAction,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { NEW_POLICY, PolicyForm, writePolicy } from "../components/PolicyForm";
import { ServerTools } from "../components/ServerTools";
import { serverSummary, useServers, usePolicies } from "../lib/servers";

/** Every server in one searchable list, each with its rule in plain words. */
export function Servers() {
  const { servers, isPending, isError, refetch } = useServers();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q === "" ? servers : servers.filter((s) => s.slug.includes(q));
  let status: "loading" | "error" | "empty" | "no-results" | "ready" = "ready";
  if (isPending) status = "loading";
  else if (isError) status = "error";
  else if (servers.length === 0) status = "empty";
  else if (shown.length === 0) status = "no-results";
  return (
    <ListPage
      title="Servers"
      action={
        <Button asChild>
          <Link to="/servers/new">Add server rule</Link>
        </Button>
      }
      {...(servers.length > 0
        ? {
            search: {
              value: query,
              onChange: setQuery,
              placeholder: "Search servers",
            },
          }
        : {})}
      status={status}
      error="Servers couldn’t be loaded."
      onRetry={refetch}
      empty={{ title: "No servers" }}
      onClearFilters={() => {
        setQuery("");
      }}
      linkAs={Link}
      aria-label="Servers"
      items={shown.map((server) => ({
        id: server.slug,
        title: server.slug,
        description: serverSummary(server),
        to: `/servers/${encodeURIComponent(server.slug)}`,
      }))}
    />
  );
}

/** Add a rule for a server that has none yet. */
export function NewServerRule() {
  const { servers, isPending, isError, refetch } = useServers();
  const choices = servers
    .filter((s) => s.policy === undefined)
    .map((s) => s.slug);
  let status: "loading" | "error" | "ready" = "ready";
  if (isPending) status = "loading";
  else if (isError) status = "error";
  return (
    <SettingsPage
      title="Add server rule"
      status={status}
      error="Servers couldn’t be loaded."
      onRetry={refetch}
    >
      {choices.length === 0 ? (
        <EmptyState title="Every server already has a rule." />
      ) : (
        <PolicyForm
          slug={null}
          exists={false}
          initial={NEW_POLICY}
          choices={choices}
        />
      )}
    </SettingsPage>
  );
}

/** One server: its policy form and its tools' always-ask switches. */
export function ServerDetail() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const policies = usePolicies();
  const { servers } = useServers();
  const policy = policies.data?.policies.find((p) => p.slug === slug)?.policy;
  const remove = useAction(async () => {
    await writePolicy(queryClient, slug, null);
    await navigate("/servers");
  });

  if (policies.isPending || policies.isError)
    return (
      <SettingsPage
        title={slug}
        status={policies.isPending ? "loading" : "error"}
        error="This server couldn’t be loaded."
        onRetry={() => void policies.refetch()}
      />
    );
  const entry = servers.find((s) => s.slug === slug);
  if (entry === undefined)
    return (
      <SettingsPage title={slug}>
        <EmptyState title={`No server called ${slug}.`} />
      </SettingsPage>
    );
  return (
    <SettingsPage
      title={slug}
      description={serverSummary(entry)}
      {...(policy === undefined
        ? {}
        : {
            menu: [
              {
                label: "Remove policy",
                onSelect: () => void remove.run(),
                confirm: {
                  title: `Remove the ${slug} policy?`,
                  description:
                    "Calls to this server stop being gated. You'll confirm with a passkey first.",
                  confirmLabel: "Remove",
                },
              },
            ],
          })}
    >
      <ActionMessage tone="error">{remove.error}</ActionMessage>
      <SettingsSection title="Policy">
        <PolicyForm
          key={slug}
          slug={slug}
          exists={policy !== undefined}
          initial={policy ?? NEW_POLICY}
        />
      </SettingsSection>
      <SettingsSection title="Tools">
        <ServerTools slug={slug} />
      </SettingsSection>
    </SettingsPage>
  );
}
