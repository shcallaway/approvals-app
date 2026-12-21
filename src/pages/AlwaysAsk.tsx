import { useQueryClient } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  EmptyCard,
  ErrorText,
  PageHeader,
  PageStatus,
} from "@/components/page";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import type { PinSetResult } from "../gen/api";
import { isUserCancel } from "../lib/action";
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

function Search({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange(v: string): void;
  label: string;
}) {
  return (
    <div className="relative">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
      />
    </div>
  );
}

/** Servers whose tools can be pinned; pinned servers first. */
export function AlwaysAsk() {
  const pins = usePins();
  const [query, setQuery] = useState("");
  const all = [...(pins.data?.servers ?? [])].sort(
    (a, b) =>
      Number(b.strong || b.rules.length > 0) -
        Number(a.strong || a.rules.length > 0) || a.slug.localeCompare(b.slug),
  );
  const q = query.trim().toLowerCase();
  const servers = q ? all.filter((s) => s.slug.includes(q)) : all;
  return (
    <>
      <PageHeader
        title="Always ask me"
        description="Tools that always wait for you, even during auto-approve."
      />
      {pins.isPending || pins.isError ? (
        <PageStatus
          loading={pins.isPending}
          error={pins.isError ? errorMessage(pins.error) : undefined}
          onRetry={() => void pins.refetch()}
        />
      ) : all.length === 0 ? (
        <EmptyCard title="No servers" />
      ) : (
        <>
          <Search value={query} onChange={setQuery} label="Search servers" />
          {servers.length === 0 ? (
            <EmptyCard
              title="Nothing matches"
              description="Try a different search."
            >
              <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </EmptyCard>
          ) : (
            <ItemGroup className="gap-2">
              {servers.map((s) => (
                <Item key={s.slug} variant="outline" asChild>
                  <Link to={`/always-ask/${encodeURIComponent(s.slug)}`}>
                    <ItemContent>
                      <ItemTitle>{s.slug}</ItemTitle>
                      <ItemDescription>
                        {s.strong
                          ? "Every tool asks, with your passkey"
                          : s.pinned_count !== null
                            ? s.pinned_count === 0
                              ? "None pinned"
                              : `${s.pinned_count} pinned`
                            : s.rules.length === 0
                              ? "None pinned"
                              : "Some pinned"}
                      </ItemDescription>
                    </ItemContent>
                  </Link>
                </Item>
              ))}
            </ItemGroup>
          )}
        </>
      )}
    </>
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
  onToggle(on: boolean): void;
}) {
  const glob = tool.pinned_by.find((p) => p.kind === "glob");
  const idle = tool.pinned && tool.held === "never" && !strong;
  return (
    <Item variant="outline">
      {!strong && (
        <ItemMedia>
          <Checkbox
            checked={tool.pinned}
            disabled={busy}
            onCheckedChange={(v) => onToggle(v === true)}
            aria-label={`Always ask me for ${tool.title ?? tool.name}`}
          />
        </ItemMedia>
      )}
      <ItemContent className="min-w-0">
        <ItemTitle className="flex-wrap break-all">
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
        </ItemTitle>
        {tool.description && (
          <ItemDescription>{tool.description}</ItemDescription>
        )}
      </ItemContent>
    </Item>
  );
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
  const tools = [...(detail?.tools ?? [])].sort(pinnedFirst);
  const q = query.trim().toLowerCase();
  const shown = q
    ? tools.filter((t) =>
        `${t.name} ${t.title ?? ""} ${t.description}`.toLowerCase().includes(q),
      )
    : tools;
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
      await api<PinSetResult>("/pins", {
        method: "POST",
        body: {
          server: slug,
          tool: tool.name,
          pinned,
          ...(removePatterns ? { remove_patterns: removePatterns } : {}),
          ...(assertion ? { assertion } : {}),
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
    if (on) return void send(tool, true);
    const globs = tool.pinned_by
      .filter((p) => p.kind === "glob")
      .map((p) => p.pattern);
    if (globs.length > 0) setGlobOff({ tool, patterns: globs });
    else void send(tool, false);
  }

  const covered = globOff
    ? tools.filter((t) => globOff.patterns.some((p) => globMatches(p, t.name)))
    : [];

  return (
    <>
      <PageHeader
        title={slug}
        description={
          strong
            ? "Every tool asks, with your passkey."
            : detail && detail.tools_status === "ok"
              ? plural(effectivePins.length, "effective pin")
              : undefined
        }
      />
      {server.isPending ||
      server.isError ||
      detail?.tools_status === "unavailable" ? (
        <PageStatus
          loading={server.isPending}
          error="Couldn’t load this server’s tools."
          onRetry={() => void server.refetch()}
        />
      ) : detail?.tools_status !== "ok" ? (
        <ErrorText>
          {detail?.tools_status === "query_first"
            ? "This server has no fixed tool list to pin."
            : "Can't reach this server to list its tools right now."}
        </ErrorText>
      ) : (
        <>
          <Search value={query} onChange={setQuery} label="Search tools" />
          <ErrorText>{error}</ErrorText>
          {shown.length === 0 ? (
            <EmptyCard
              title="Nothing matches"
              description="Try a different search."
            >
              <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </EmptyCard>
          ) : (
            <ItemGroup className="gap-2">
              {listed.map((tool) => (
                <Row
                  key={tool.name}
                  tool={tool}
                  strong={strong}
                  busy={busy === tool.name}
                  onToggle={(on) => toggle(tool, on)}
                />
              ))}
            </ItemGroup>
          )}
          {!strong && idlePins.length > 0 && (
            <>
              <h2 className="text-lg font-semibold">Pins with no effect</h2>
              <ItemGroup className="gap-2">
                {idlePins.map((tool) => (
                  <Row
                    key={tool.name}
                    tool={tool}
                    strong={false}
                    busy={busy === tool.name}
                    onToggle={(on) => toggle(tool, on)}
                  />
                ))}
              </ItemGroup>
            </>
          )}
        </>
      )}
      <AlertDialog
        open={globOff !== null}
        onOpenChange={(open) => !open && setGlobOff(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {globOff
                ? `Remove the ${globOff.patterns.join(", ")} ${globOff.patterns.length === 1 ? "pin" : "pins"}?`
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This pin covers {plural(covered.length, "tool")}. Removing it
              stops asking about all of them. You'll confirm with Face ID.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-40 list-none overflow-y-auto text-sm">
            {covered.map((t) => (
              <li key={t.name} className="truncate">
                {t.title ?? t.name}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy !== null}
              onClick={(e) => {
                e.preventDefault();
                if (globOff) void send(globOff.tool, false, globOff.patterns);
              }}
            >
              Remove ({plural(covered.length, "tool")})
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
