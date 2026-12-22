import {
  ActionMessage,
  Badge,
  Checkbox,
  ConfirmDialog,
  DataList,
  DataListItem,
  FilterBar,
  isUserCancel,
  ListPage,
  ListRow,
  ListRowContent,
  ListRowDescription,
  ListRowTitle,
  SectionHeader,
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
      filters={
        all.length > 0 && (
          <FilterBar
            search={{
              value: query,
              onChange: (e) => {
                setQuery(e.target.value);
              },
              placeholder: "Search servers",
              "aria-label": "Search servers",
            }}
          />
        )
      }
      status={pinsStatus(pins, all.length, servers.length)}
      error={pins.isError ? errorMessage(pins.error) : undefined}
      onRetry={() => void pins.refetch()}
      onClearFilters={() => {
        setQuery("");
      }}
    >
      <DataList>
        {servers.map((s) => (
          <DataListItem key={s.slug}>
            <ListRow asChild>
              <Link to={`/always-ask/${encodeURIComponent(s.slug)}`}>
                <ListRowContent>
                  <ListRowTitle>{s.slug}</ListRowTitle>
                  <ListRowDescription>{serverSummary(s)}</ListRowDescription>
                </ListRowContent>
              </Link>
            </ListRow>
          </DataListItem>
        ))}
      </DataList>
    </ListPage>
  );
}

function Row({
  tool,
  strong,
  busy,
  onToggle,
}: {
  tool: PinTool;
  strong: boolean;
  busy: boolean;
  onToggle: (on: boolean) => void;
}) {
  const glob = tool.pinned_by.find((p) => p.kind === "glob");
  const idle = tool.pinned && tool.held === "never" && !strong;
  return (
    <DataListItem>
      <ListRow interactive={false}>
        {!strong && (
          <Checkbox
            checked={tool.pinned}
            disabled={busy}
            onCheckedChange={(v) => {
              onToggle(v === true);
            }}
            aria-label={`Always ask me for ${tool.title ?? tool.name}`}
          />
        )}
        <ListRowContent>
          <ListRowTitle className="flex-wrap break-all">
            {tool.title ?? tool.name}
            {!strong && glob && (
              <Badge
                variant="secondary"
                title="Pinned with every tool matching this pattern"
              >
                via {glob.pattern}
              </Badge>
            )}
            {idle && (
              <Badge
                variant="outline"
                title="Runs without asking today, so this pin has no effect yet"
              >
                No effect yet
              </Badge>
            )}
          </ListRowTitle>
          {tool.description && (
            <ListRowDescription>{tool.description}</ListRowDescription>
          )}
        </ListRowContent>
      </ListRow>
    </DataListItem>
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
  const idlePins = shown.filter((t) => t.pinned && t.held === "never");
  const listed = strong ? shown : shown.filter((t) => !idlePins.includes(t));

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
    <ListPage
      title={slug}
      {...descriptionProps(strong, detail?.tools_status, effectivePins.length)}
      filters={
        !server.isPending && !unavailable ? (
          <FilterBar
            search={{
              value: query,
              onChange: (e) => {
                setQuery(e.target.value);
              },
              placeholder: "Search tools",
              "aria-label": "Search tools",
            }}
          />
        ) : null
      }
      status={serverStatus(server.isPending, unavailable, shown.length)}
      error={failure}
      {...(server.isError || detail?.tools_status === "unavailable"
        ? {
            onRetry: () => {
              void server.refetch();
            },
          }
        : {})}
      onClearFilters={() => {
        setQuery("");
      }}
    >
      {error !== null && <ActionMessage tone="error">{error}</ActionMessage>}
      <DataList>
        {listed.map((tool) => (
          <Row
            key={tool.name}
            tool={tool}
            strong={strong}
            busy={busy === tool.name}
            onToggle={(on) => {
              toggle(tool, on);
            }}
          />
        ))}
      </DataList>
      {!strong && idlePins.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader title="Pins with no effect" />
          <DataList>
            {idlePins.map((tool) => (
              <Row
                key={tool.name}
                tool={tool}
                strong={false}
                busy={busy === tool.name}
                onToggle={(on) => {
                  toggle(tool, on);
                }}
              />
            ))}
          </DataList>
        </section>
      )}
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
    </ListPage>
  );
}
