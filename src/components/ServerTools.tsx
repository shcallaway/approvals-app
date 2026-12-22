import {
  ActionMessage,
  Alert,
  AlertActions,
  AlertTitle,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  isUserCancel,
  LoadingState,
  ResourceList,
  type ResourceListItem,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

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
} from "../lib/pins";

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

interface RowContext {
  strong: boolean;
  busy: string | null;
  toggle: (tool: PinTool, on: boolean) => void;
}

function rowToggle(tool: PinTool, ctx: RowContext): Partial<ResourceListItem> {
  if (ctx.strong) return {};
  return {
    toggle: {
      label: "Always ask",
      checked: tool.pinned,
      disabled: ctx.busy !== null,
      onChange: (on) => {
        ctx.toggle(tool, on);
      },
    },
  };
}

function toolItem(tool: PinTool, ctx: RowContext): ResourceListItem {
  const { strong } = ctx;
  const glob = tool.pinned_by.find((p) => p.kind === "glob");
  const idle = tool.pinned && tool.held === "never" && !strong;
  const note = [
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
    ...rowToggle(tool, ctx),
  };
}

/** One server's tools, each with its "Always ask" switch; pinned tools first. */
export function ServerTools({ slug }: { slug: string }) {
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
      // Pins are part of the server's policy, so its form reloads too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pinServerKey(slug) }),
        queryClient.invalidateQueries({ queryKey: PINS_KEY, exact: true }),
        queryClient.invalidateQueries({ queryKey: ["policies"] }),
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

  if (server.isPending) return <LoadingState />;
  if (detail?.tools_status === "query_first")
    return <EmptyState title={failureMessage(detail.tools_status)} />;
  if (server.isError || detail?.tools_status !== "ok")
    return (
      <Alert tone="warning">
        <AlertTitle>{failureMessage(detail?.tools_status)}</AlertTitle>
        <AlertActions>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void server.refetch();
            }}
          >
            Retry
          </Button>
        </AlertActions>
      </Alert>
    );

  return (
    <>
      {strong ? (
        <p className="text-sm text-muted-foreground">
          Every tool asks, with your passkey.
        </p>
      ) : (
        <Input
          type="search"
          value={query}
          placeholder="Search tools"
          aria-label="Search tools"
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
      )}
      <ActionMessage tone="error">{error}</ActionMessage>
      {shown.length === 0 ? (
        <EmptyState
          title={
            tools.length === 0
              ? "No tools"
              : `No tool matches “${query.trim()}”`
          }
        />
      ) : (
        <ResourceList
          aria-label="Tools"
          items={shown.map((tool) => toolItem(tool, { strong, busy, toggle }))}
        />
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
    </>
  );
}
