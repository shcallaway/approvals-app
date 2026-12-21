import type {
  ApprovalBatch,
  ApprovalList,
  ApprovalRequest,
  BulkDecisionResult,
} from "@shcallaway/approvals-protocol";
import { useQueryClient } from "@tanstack/react-query";
import { InboxIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Item as ItemRow,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePending } from "../App";
import { useTurnOff } from "../components/AutoApprove";
import { api, errorMessage } from "../lib/api";
import { isUserCancel } from "../lib/action";
import {
  countdown,
  MODE_TITLES,
  useLiveMode,
  useNow,
  useRecentRequests,
} from "../lib/autoApprove";
import { plural, relative, splitOperation, statusBadge } from "../lib/format";
import { assertFor } from "../lib/passkey";
import { usePasskeys } from "../lib/passkeys";

type Item = ApprovalRequest | ApprovalBatch;

function rows(list: ApprovalList | undefined): Item[] {
  if (!list) return [];
  const items: Item[] = [
    ...list.batches,
    ...list.requests.filter((r) => !r.batch_id),
  ];
  return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Most items one bulk decision may carry (gateway cap). */
const BULK_CAP = 100;
const AUTO_RAN_PREVIEW_LIMIT = 3;

/** "3 approved, 1 already expired": what a decision did, item by item. */
function outcomeText(r: BulkDecisionResult): string {
  const done = r.decision === "approved" ? "approved" : "denied";
  const parts = [
    r.decided > 0 ? `${r.decided} ${done}` : null,
    r.already_decided > 0 ? `${r.already_decided} already decided` : null,
    r.expired > 0 ? `${r.expired} expired` : null,
    r.failed > 0 ? `${r.failed} couldn't be ${done}` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "Nothing to decide.";
}

function titleOf(item: Item) {
  return item.kind === "batch" ? item.title : splitOperation(item.operation)[1];
}

function sourceOf(item: Item) {
  return item.kind === "batch"
    ? plural(item.item_count, "item")
    : splitOperation(item.operation)[0];
}

/** The mode the queue is in: one line, with the one action that changes it. */
function QueueStatus() {
  const { query, window, mode } = useLiveMode();
  const passkeys = usePasskeys();
  const { turnOff, busy, error } = useTurnOff(window?.id);
  const now = useNow(window?.expires_at != null);
  if (!query.data) return null;
  const enforcement = passkeys.data?.mode;
  if (enforcement === "shadow" || enforcement === "off") {
    return (
      <Alert>
        <TriangleAlertIcon />
        <AlertDescription>
          {enforcement === "shadow"
            ? "Shadow mode: gated calls are recorded and run normally"
            : "Approvals are off: policies aren't evaluated"}
        </AlertDescription>
      </Alert>
    );
  }
  if (!window) {
    return (
      <p className="text-sm text-muted-foreground">
        {MODE_TITLES[mode]}: every gated call waits for you.{" "}
        <Link to="/auto-approve" className="underline underline-offset-4">
          Change
        </Link>
      </p>
    );
  }
  const left =
    window.expires_at === null
      ? null
      : Math.ceil((Date.parse(window.expires_at) - now) / 1000);
  return (
    <div className="flex flex-col gap-2">
      <Alert>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {MODE_TITLES[window.kind]} on
            {left !== null && (
              <>
                {" "}
                · <span className="tabular-nums">{countdown(left)}</span> left
              </>
            )}
          </span>
          <LoadingButton
            variant="outline"
            size="sm"
            loading={busy}
            onClick={() => void turnOff()}
          >
            Turn off
          </LoadingButton>
        </AlertDescription>
      </Alert>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Needs attention and names the fix: enforcement waits for a first passkey. */
function FirstPasskeyNotice() {
  const q = usePasskeys();
  if (!q.data || q.data.mode === "enforce") return null;
  if (q.data.configured_mode !== "enforce") return null;
  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>Enforcement is on but waits for your first passkey.</span>
        <Button asChild size="sm" variant="outline">
          <Link to="/passkeys">Add a passkey</Link>
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function RanOnTheirOwn() {
  const { query, window } = useLiveMode();
  if (!window || !query.data) return null;
  const ran = [
    ...query.data.recent_batches
      .filter((b) => b.window_id === window.id)
      .map((row) => ({
        key: `batch:${row.id}`,
        title: row.title,
        href: `/b/${row.id}`,
        meta: `${plural(row.items.length, "item")}, each reviewed`,
        at: row.created_at,
      })),
    ...query.data.recent
      .filter((c) => c.window_id === window.id)
      .map((row) => ({
        key: `call:${row.id}`,
        title: splitOperation(row.operation)[1],
        href: null,
        meta: row.judge_reason ?? `${row.slug} · ${row.requested_by}`,
        at: row.created_at,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (ran.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Ran on their own · {ran.length}</CardTitle>
        <CardAction>
          <Button asChild variant="link" size="sm">
            <Link to="?view=recent">See all</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ItemGroup>
          {ran.slice(0, AUTO_RAN_PREVIEW_LIMIT).map((row) => (
            <ItemRow
              key={row.key}
              size="sm"
              className="flex-nowrap items-start px-0"
            >
              <ItemContent className="min-w-0">
                <ItemTitle className="block w-full min-w-0 [overflow-wrap:anywhere]">
                  {row.href ? (
                    <Link to={row.href} className="hover:underline">
                      {row.title}
                    </Link>
                  ) : (
                    row.title
                  )}
                </ItemTitle>
                <ItemDescription className="break-words">
                  {row.meta}
                </ItemDescription>
              </ItemContent>
              <ItemActions className="shrink-0 text-xs text-muted-foreground">
                {relative(row.at)}
              </ItemActions>
            </ItemRow>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  );
}

function History({ items }: { items: Item[] }) {
  if (items.length === 0)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No history</EmptyTitle>
          <EmptyDescription>Decided requests show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <Card>
      <CardContent>
        <ItemGroup>
          {items.map((item) => {
            const [text, variant] = statusBadge(item.status);
            return (
              <ItemRow
                key={item.id}
                size="sm"
                className="flex-nowrap items-start px-0"
              >
                <ItemContent className="min-w-0">
                  <ItemTitle className="block w-full min-w-0 [overflow-wrap:anywhere]">
                    <Link
                      to={
                        item.kind === "batch"
                          ? `/b/${item.id}`
                          : `/r/${item.id}`
                      }
                      className="hover:underline"
                    >
                      {titleOf(item)}
                    </Link>
                  </ItemTitle>
                  <ItemDescription className="break-words">
                    {sourceOf(item)} · {item.requested_by} ·{" "}
                    {relative(item.decided_at ?? item.created_at)}
                  </ItemDescription>
                </ItemContent>
                <ItemActions className="shrink-0">
                  <Badge variant={variant}>{text}</Badge>
                </ItemActions>
              </ItemRow>
            );
          })}
        </ItemGroup>
      </CardContent>
    </Card>
  );
}

/** The pending queue: select rows to decide in bulk, or decide one row. */
function Queue({
  items,
  noPasskey,
  onDecide,
}: {
  items: Item[];
  noPasskey: boolean;
  onDecide(decision: string, ids: string[]): Promise<string | undefined>;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<{ decision: string; ids: string[] } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const blocked = (item: Item) => item.passkey_required && noPasskey;
  const selected = items.filter((i) => picked.has(i.id));
  const selectable = items.slice(0, BULK_CAP);
  const allPicked =
    selectable.length > 0 && selectable.every((i) => picked.has(i.id));
  const selectionBlocked = selected.some(blocked);

  async function decide(decision: string, ids: string[]) {
    setBusy({ decision, ids });
    setError(null);
    setNotice(null);
    try {
      const outcome = await onDecide(decision, ids);
      if (outcome) setNotice(outcome);
      setPicked((current) => {
        const next = new Set(current);
        for (const id of ids) next.delete(id);
        return next;
      });
    } catch (err) {
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const toggle = (id: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  if (items.length === 0)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>Nothing waiting for you</EmptyTitle>
          <EmptyDescription>
            Requests from your agents show up here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  const bulk = items.length >= 2;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Waiting for you</CardTitle>
        <CardDescription>{plural(items.length, "request")}</CardDescription>
        {bulk && selected.length > 0 && (
          <CardAction className="flex gap-2">
            <LoadingButton
              size="sm"
              variant="outline"
              loading={busy?.decision === "deny" && busy.ids.length > 1}
              disabled={busy !== null}
              onClick={() =>
                void decide(
                  "deny",
                  selected.map((i) => i.id),
                )
              }
            >
              Deny {selected.length}
            </LoadingButton>
            <LoadingButton
              size="sm"
              loading={busy?.decision === "approve" && busy.ids.length > 1}
              disabled={busy !== null || selectionBlocked}
              onClick={() =>
                void decide(
                  "approve",
                  selected.map((i) => i.id),
                )
              }
            >
              Approve {selected.length}
            </LoadingButton>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Table>
          <TableHeader>
            <TableRow>
              {bulk && (
                <TableHead className="w-8">
                  <Checkbox
                    aria-label={`Select all ${items.length}`}
                    checked={
                      allPicked
                        ? true
                        : selected.length > 0
                          ? "indeterminate"
                          : false
                    }
                    onCheckedChange={(v) =>
                      setPicked(
                        v === true
                          ? new Set(selectable.map((i) => i.id))
                          : new Set(),
                      )
                    }
                  />
                </TableHead>
              )}
              <TableHead>Request</TableHead>
              <TableHead className="hidden text-right sm:table-cell">
                Decision
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const rowBusy = busy?.ids.includes(item.id) ?? false;
              return (
                <TableRow
                  key={item.id}
                  data-state={picked.has(item.id) ? "selected" : undefined}
                >
                  {bulk && (
                    <TableCell>
                      <Checkbox
                        aria-label={`Select ${titleOf(item)}`}
                        checked={picked.has(item.id)}
                        disabled={
                          !picked.has(item.id) && picked.size >= BULK_CAP
                        }
                        onCheckedChange={(v) => toggle(item.id, v === true)}
                      />
                    </TableCell>
                  )}
                  <TableCell className="w-full max-w-0 whitespace-normal">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={
                          item.kind === "batch"
                            ? `/b/${item.id}`
                            : `/r/${item.id}`
                        }
                        className="font-medium break-all hover:underline"
                      >
                        {titleOf(item)}
                      </Link>
                      {item.kind === "batch" && (
                        <Badge variant="secondary">Batch</Badge>
                      )}
                      {item.passkey_required && (
                        <Badge variant="outline">Passkey</Badge>
                      )}
                    </div>
                    <div className="text-muted-foreground">
                      {sourceOf(item)} · {item.requested_by} · expires{" "}
                      {relative(item.expires_at)}
                    </div>
                    <div className="mt-2 flex gap-2 sm:hidden">
                      <LoadingButton
                        size="sm"
                        variant="outline"
                        loading={
                          rowBusy &&
                          busy?.decision === "deny" &&
                          busy.ids.length === 1
                        }
                        disabled={busy !== null}
                        onClick={() => void decide("deny", [item.id])}
                      >
                        Deny
                      </LoadingButton>
                      <LoadingButton
                        size="sm"
                        loading={
                          rowBusy &&
                          busy?.decision === "approve" &&
                          busy.ids.length === 1
                        }
                        disabled={busy !== null || blocked(item)}
                        onClick={() => void decide("approve", [item.id])}
                      >
                        Approve
                      </LoadingButton>
                    </div>
                    {blocked(item) && (
                      <div className="text-muted-foreground">
                        Needs a passkey ·{" "}
                        <Link
                          to="/passkeys"
                          className="underline underline-offset-4"
                        >
                          Add one
                        </Link>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-right sm:table-cell">
                    <div className="flex justify-end gap-2">
                      <LoadingButton
                        size="sm"
                        variant="outline"
                        loading={
                          rowBusy &&
                          busy?.decision === "deny" &&
                          busy.ids.length === 1
                        }
                        disabled={busy !== null}
                        onClick={() => void decide("deny", [item.id])}
                      >
                        Deny
                      </LoadingButton>
                      <LoadingButton
                        size="sm"
                        loading={
                          rowBusy &&
                          busy?.decision === "approve" &&
                          busy.ids.length === 1
                        }
                        disabled={busy !== null || blocked(item)}
                        onClick={() => void decide("approve", [item.id])}
                      >
                        Approve
                      </LoadingButton>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ErrorText>{error}</ErrorText>
        {notice && (
          <Alert role="status">
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

export function Inbox() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "recent" ? "recent" : "pending";
  const pending = usePending();
  const recent = useRecentRequests(view === "recent");
  const passkeys = usePasskeys();
  const q = view === "pending" ? pending : recent;
  const items = rows(q.data);
  const noPasskey =
    passkeys.data !== undefined && passkeys.data.passkeys.length === 0;

  async function decide(decision: string, ids: string[]) {
    const verdict = decision === "approve" ? "approved" : "denied";
    const chosen = items.filter((i) => ids.includes(i.id));
    const bulk = chosen.map((i) => ({ kind: i.kind, id: i.id }));
    try {
      // One passkey prompt for the whole selection, only when something needs it.
      const assertion =
        verdict === "approved" && chosen.some((i) => i.passkey_required)
          ? await assertFor("/decisions/options", {
              decision: verdict,
              items: bulk,
            })
          : undefined;
      const result = await api<BulkDecisionResult>("/decisions", {
        method: "POST",
        body: { decision: verdict, items: bulk, assertion },
      });
      // A clean single decision needs no message: the row leaves the queue.
      return result.decided === bulk.length && bulk.length === 1
        ? undefined
        : outcomeText(result);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    }
  }

  return (
    <>
      <PageHeader title="Approvals" />
      <Tabs
        value={view}
        onValueChange={(v) =>
          setParams(v === "recent" ? { view: "recent" } : {}, { replace: true })
        }
      >
        <TabsList aria-label="Approval history">
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="recent">Recent</TabsTrigger>
        </TabsList>
      </Tabs>
      {q.isPending || q.isError ? (
        <PageStatus
          loading={q.isPending}
          error="Approvals couldn’t be loaded."
          onRetry={() => void q.refetch()}
        />
      ) : view === "pending" ? (
        <>
          <FirstPasskeyNotice />
          <QueueStatus />
          <Queue items={items} noPasskey={noPasskey} onDecide={decide} />
          <RanOnTheirOwn />
        </>
      ) : (
        <History items={items} />
      )}
    </>
  );
}
