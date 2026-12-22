import {
  ActionMessage,
  ConfirmDialog,
  isUserCancel,
  ListPage,
  type ResourceListItem,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { PinSetResultSchema } from "../gen/schemas.gen";
import { api, errorMessage } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";
import {
  globMatches,
  PINS_KEY,
  type PinTool,
  pinnedFirst,
  pinServerKey,
  usePinServer,
  usePins,
} from "../lib/pins";

type ListStatus = "loading" | "error" | "empty" | "no-results" | "ready";

function pinsStatus(
  pins: { isPending: boolean; isError: boolean },
  total: number,
  shown: number,
): ListStatus {
  if (pins.isPending) return "loading";
  if (pins.isError) return "error";
  if (total === 0) return "empty";
  return shown === 0 ? "no-results" : "ready";
}

function serverStatus(
  isPending: boolean,
  unavailable: boolean,
  shown: number,
): ListStatus {
  if (isPending) return "loading";
  if (unavailable) return "error";
  return shown === 0 ? "no-results" : "ready";
}

function serverSummary(s: {
  strong: boolean;
  pinned_count: number | null;
  rules: unknown[];
}): string {
  if (s.strong) return "Every tool asks, with your passkey";
  if (s.pinned_count !== null)
    return s.pinned_count === 0 ? "None pinned" : `${s.pinned_count} pinned`;
  return s.rules.length === 0 ? "None pinned" : "Some pinned";
}

/** Servers whose tools can be pinned; pinned servers first. */
export function AlwaysAsk() {
  const pins = usePins();
  const [query, setQuery] = useState("");
  const all = (pins.data?.servers ?? []).toSorted(
    (a, b) =>
      Number(b.strong || b.rules.length > 0) -
        Number(a.strong || a.rules.length > 0) || a.slug.localeCompare(b.slug),
  );
  const q = query.trim().toLowerCase();
  const servers = q === "" ? all : all.filter((s) => s.slug.includes(q));
  return (
    <ListPage
      title="Always ask me"
      description="Tools that always wait for you, even during auto-approve."
      {...(all.length > 0
        ? {
            search: {
              value: query,
              onChange: setQuery,
              placeholder: "Search servers",
            },
          }
        : {})}
      status={pinsStatus(pins, all.length, servers.length)}
      error={pins.isError ? errorMessage(pins.error) : undefined}
      onRetry={() => void pins.refetch()}
      onClearFilters={() => {
        setQuery("");
      }}
      empty={{ title: "No servers" }}
      linkAs={Link}
      aria-label="Servers"
      items={servers.map((s) => ({
        id: s.slug,
        title: s.slug,
        description: serverSummary(s),
        to: `/always-ask/${encodeURIComponent(s.slug)}`,
      }))}
    />
  );
}

/** Why the tool list can't be shown, from the server's tools_status. */
function failureMessage(toolsStatus: string | undefined): string {
  if (toolsStatus === "query_first")
    return "This server has no fixed tool list to pin.";
  if (
    toolsStatus !== undefined &&
    toolsStatus !== "ok" &&
    toolsStatus !== "unavailable"
  )
    return "Can't reach this server to list its tools right now.";
  return "Couldn’t load this server’s tools.";
}

/** The page description; omitted (not undefined) when there is none. */
function descriptionProps(
  strong: boolean,
  toolsStatus: string | undefined,
  effectivePins: number,
): { description?: string } {
  if (strong) return { description: "Every tool asks, with your passkey." };
  if (toolsStatus === "ok")
    return { description: plural(effectivePins, "effective pin") };
  return {};
}

interface RowContext {
  strong: boolean;
  busy: string | null;
  toggle: (tool: PinTool, on: boolean) => void;
}

function rowActions(tool: PinTool, ctx: RowContext): Partial<ResourceListItem> {
  const { strong, toggle } = ctx;
  if (strong) return {};
  if (!tool.pinned)
    return {
      action: {
        label: "Always ask",
        loading: ctx.busy === tool.name,
        onClick: () => {
          toggle(tool, true);
        },
      },
    };
  const hasGlob = tool.pinned_by.some((p) => p.kind === "glob");
  const name = tool.title ?? tool.name;
  return {
    menu: [
      {
        label: "Stop asking",
        onSelect: () => {
          toggle(tool, false);
        },
        ...(hasGlob
          ? {}
          : {
              confirm: {
                title: `Stop asking about ${name}?`,
                description: "You'll confirm with Face ID.",
                confirmLabel: "Stop asking",
              },
            }),
      },
    ],
  };
}

function toolItem(tool: PinTool, ctx: RowContext): ResourceListItem {
  const { strong } = ctx;
  const glob = tool.pinned_by.find((p) => p.kind === "glob");
  const idle = tool.pinned && tool.held === "never" && !strong;
  const note = [
    !strong && tool.pinned ? "Always asks me" : null,
    !strong && glob ? `via ${glob.pattern}` : null,
    idle ? "No effect yet: runs without asking today" : null,
    tool.description === "" ? null : tool.description,
  ]
    .filter((n) => n !== null)
    .join(" · ");
  return {
    id: tool.name,
    title: tool.title ?? tool.name,
    ...(note === "" ? {} : { description: note }),
    ...rowActions(tool, ctx),
  };
}

/** One server's tools, each with its "Always ask me" switch. */
export function AlwaysAskServer() {
  const { slug = "" } = useParams();
  const queryClient = useQueryClient();
  const server = usePinServer(slug);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [globOff, setGlobOff] = useState<{
    tool: PinTool;
    patterns: string[];
  } | null>(null);

  const detail = server.data;
  const strong = detail?.strong ?? false;
  const tools = (detail?.tools ?? []).toSorted(pinnedFirst);
  const q = query.trim().toLowerCase();
  const shown =
    q === ""
      ? tools
      : tools.filter((t) =>
          `${t.name} ${t.title ?? ""} ${t.description}`
            .toLowerCase()
            .includes(q),
        );
  const effectivePins = tools.filter((t) => t.pinned && t.held !== "never");

  async function send(
    tool: PinTool,
    pinned: boolean,
    removePatterns?: string[],
  ) {
    setBusy(tool.name);
    setError(null);
    try {
      // Pinning tightens; only turning a switch off asks for Face ID.
      const assertion = pinned ? undefined : await stepUp("pins");
      await api("/pins", PinSetResultSchema, {
        method: "POST",
        body: {
          server: slug,
          tool: tool.name,
          pinned,
          ...(removePatterns === undefined
            ? {}
            : { remove_patterns: removePatterns }),
          ...(assertion === undefined ? {} : { assertion }),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pinServerKey(slug) }),
        queryClient.invalidateQueries({ queryKey: PINS_KEY, exact: true }),
      ]);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      await queryClient.invalidateQueries({ queryKey: pinServerKey(slug) });
    } finally {
      setBusy(null);
      setGlobOff(null);
    }
  }

  function toggle(tool: PinTool, on: boolean) {
    if (on) {
      void send(tool, true);
      return;
    }
    const globs = tool.pinned_by
      .filter((p) => p.kind === "glob")
      .map((p) => p.pattern);
    if (globs.length > 0) setGlobOff({ tool, patterns: globs });
    else void send(tool, false);
  }

  const covered =
    globOff === null
      ? []
      : tools.filter((t) =>
          globOff.patterns.some((p) => globMatches(p, t.name)),
        );

  const unavailable =
    server.isError ||
    detail?.tools_status === "unavailable" ||
    (detail !== undefined && detail.tools_status !== "ok");
  const failure = failureMessage(detail?.tools_status);

  return (
    <>
      <ListPage
        title={slug}
        {...descriptionProps(
          strong,
          detail?.tools_status,
          effectivePins.length,
        )}
        {...(!server.isPending && !unavailable
          ? {
              search: {
                value: query,
                onChange: setQuery,
                placeholder: "Search tools",
              },
            }
          : {})}
        status={serverStatus(server.isPending, unavailable, shown.length)}
        error={failure}
        {...(server.isError || detail?.tools_status === "unavailable"
          ? {
              onRetry: () => {
                void server.refetch();
              },
            }
          : {})}
        {...(error === null
          ? {}
          : { meta: <ActionMessage tone="error">{error}</ActionMessage> })}
        onClearFilters={() => {
          setQuery("");
        }}
        aria-label="Tools"
        items={shown.map((tool) => toolItem(tool, { strong, busy, toggle }))}
      />
      <ConfirmDialog
        open={globOff !== null}
        onOpenChange={(open) => {
          if (!open) setGlobOff(null);
        }}
        title={
          globOff === null
            ? ""
            : `Remove the ${globOff.patterns.join(", ")} ${globOff.patterns.length === 1 ? "pin" : "pins"}?`
        }
        description={
          <>
            This pin covers {plural(covered.length, "tool")}. Removing it stops
            asking about all of them. You'll confirm with Face ID.
            <ul className="mt-2 max-h-40 list-none overflow-y-auto">
              {covered.map((t) => (
                <li key={t.name} className="truncate">
                  {t.title ?? t.name}
                </li>
              ))}
            </ul>
          </>
        }
        confirmLabel={`Remove (${plural(covered.length, "tool")})`}
        destructive
        loading={busy !== null}
        onConfirm={() => {
          if (globOff !== null)
            void send(globOff.tool, false, globOff.patterns);
        }}
      />
    </>
  );
}
