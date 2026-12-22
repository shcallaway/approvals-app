import type {
  ApprovalBatch,
  ApprovalList,
  ApprovalRequest,
  BulkDecisionResult,
} from "@shcallaway/approvals-protocol";
import {
  ActionMessage,
  Alert,
  AlertActions,
  AlertDescription,
  Badge,
  Button,
  DataList,
  DataListItem,
  DecisionQueue,
  EmptyState,
  ListPage,
  ListRow,
  ListRowContent,
  ListRowDescription,
  ListRowTitle,
  ListRowTrailing,
  SectionHeader,
  StatusLine,
  Tabs,
  TabsList,
  TabsTrigger,
  TextLink,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { InboxIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { useTurnOff } from "../components/AutoApprove";
import { BulkDecisionResultSchema } from "../gen/schemas.gen";
import { api } from "../lib/api";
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
import { usePending } from "../lib/pending";

type Item = ApprovalRequest | ApprovalBatch;

function rows(list: ApprovalList | undefined): Item[] {
  if (list === undefined) return [];
  const items: Item[] = [
    ...list.batches,
    ...list.requests.filter((r) => r.batch_id === null || r.batch_id === ""),
  ];
  return items.toSorted((a, b) => b.created_at.localeCompare(a.created_at));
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
  const now = useNow(window !== null && window.expires_at !== null);
  if (query.data === undefined) return null;
  const enforcement = passkeys.data?.mode;
  if (enforcement === "shadow" || enforcement === "off") {
    return (
      <StatusLine tone="warning">
        {enforcement === "shadow"
          ? "Shadow mode: gated calls are recorded and run normally"
          : "Approvals are off: policies aren't evaluated"}
      </StatusLine>
    );
  }
  if (window === null) {
    return (
      <StatusLine
        action={
          <TextLink asChild>
            <Link to="/auto-approve">Change</Link>
          </TextLink>
        }
      >
        {MODE_TITLES[mode]}: every gated call waits for you.
      </StatusLine>
    );
  }
  const left =
    window.expires_at === null
      ? null
      : Math.ceil((Date.parse(window.expires_at) - now) / 1000);
  return (
    <div className="flex flex-col gap-2">
      <StatusLine
        tone="info"
        action={
          <Button
            variant="link"
            size="sm"
            loading={busy}
            onClick={() => void turnOff()}
          >
            Turn off
          </Button>
        }
      >
        {MODE_TITLES[window.kind]} on
        {left !== null && (
          <>
            {" "}
            · <span className="tabular-nums">{countdown(left)}</span> left
          </>
        )}
      </StatusLine>
      {error !== null && <ActionMessage tone="error">{error}</ActionMessage>}
    </div>
  );
}

/** Needs attention and names the fix: enforcement waits for a first passkey. */
function FirstPasskeyNotice() {
  const q = usePasskeys();
  if (q.data === undefined || q.data.mode === "enforce") return null;
  if (q.data.configured_mode !== "enforce") return null;
  return (
    <Alert tone="warning">
      <AlertDescription>
        Enforcement is on but waits for your first passkey.
      </AlertDescription>
      <AlertActions>
        <Button asChild size="sm" variant="outline">
          <Link to="/passkeys">Add a passkey</Link>
        </Button>
      </AlertActions>
    </Alert>
  );
}

function RanOnTheirOwn() {
  const { query, window } = useLiveMode();
  if (window === null || query.data === undefined) return null;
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
  ].toSorted((a, b) => b.at.localeCompare(a.at));
  if (ran.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader
        title={`Ran on their own · ${ran.length}`}
        actions={
          <TextLink asChild>
            <Link to="?view=recent">See all</Link>
          </TextLink>
        }
      />
      <DataList>
        {ran.slice(0, AUTO_RAN_PREVIEW_LIMIT).map((row) => (
          <DataListItem key={row.key}>
            <ListRow interactive={false}>
              <ListRowContent>
                <ListRowTitle>
                  {row.href === null ? (
                    row.title
                  ) : (
                    <Link to={row.href} className="hover:underline">
                      {row.title}
                    </Link>
                  )}
                </ListRowTitle>
                <ListRowDescription>{row.meta}</ListRowDescription>
              </ListRowContent>
              <ListRowTrailing>{relative(row.at)}</ListRowTrailing>
            </ListRow>
          </DataListItem>
        ))}
      </DataList>
    </section>
  );
}

function History({ items }: { items: Item[] }) {
  return (
    <DataList>
      {items.map((item) => {
        const [text, variant] = statusBadge(item.status);
        return (
          <DataListItem key={item.id}>
            <ListRow asChild>
              <Link
                to={item.kind === "batch" ? `/b/${item.id}` : `/r/${item.id}`}
              >
                <ListRowContent>
                  <ListRowTitle>{titleOf(item)}</ListRowTitle>
                  <ListRowDescription>
                    {sourceOf(item)} · {item.requested_by} ·{" "}
                    {relative(item.decided_at ?? item.created_at)}
                  </ListRowDescription>
                </ListRowContent>
                <ListRowTrailing>
                  <Badge variant={variant}>{text}</Badge>
                </ListRowTrailing>
              </Link>
            </ListRow>
          </DataListItem>
        );
      })}
    </DataList>
  );
}

function inboxStatus(
  q: { isPending: boolean; isError: boolean },
  emptyHistory: boolean,
): "loading" | "error" | "empty" | "ready" {
  if (q.isPending) return "loading";
  if (q.isError) return "error";
  return emptyHistory ? "empty" : "ready";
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
  const noPasskey = passkeys.data?.passkeys.length === 0;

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
      const result = await api("/decisions", BulkDecisionResultSchema, {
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

  const status = inboxStatus(q, view === "recent" && items.length === 0);

  return (
    <Tabs
      value={view}
      onValueChange={(v) => {
        setParams(v === "recent" ? { view: "recent" } : {}, { replace: true });
      }}
    >
      <ListPage
        title="Approvals"
        tabs={
          <TabsList aria-label="Approval history">
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="recent">Recent</TabsTrigger>
          </TabsList>
        }
        status={status}
        error="Approvals couldn’t be loaded."
        onRetry={() => void q.refetch()}
        emptyState={
          <EmptyState
            icon={<InboxIcon />}
            title="No history"
            description="Decided requests show up here."
          />
        }
      >
        {view === "pending" ? (
          <>
            <FirstPasskeyNotice />
            <DecisionQueue
              label="Waiting for you"
              items={items.map((item) => ({
                id: item.id,
                title: titleOf(item),
                badges: (
                  <>
                    {item.kind === "batch" && (
                      <Badge variant="secondary">Batch</Badge>
                    )}
                    {item.passkey_required && (
                      <Badge variant="outline">Passkey</Badge>
                    )}
                  </>
                ),
                meta: `${sourceOf(item)} · ${item.requested_by} · expires ${relative(item.expires_at)}`,
                href: item.kind === "batch" ? `/b/${item.id}` : `/r/${item.id}`,
                blockedReason:
                  item.passkey_required && noPasskey ? (
                    <>
                      Needs a passkey ·{" "}
                      <TextLink asChild>
                        <Link to="/passkeys">Add one</Link>
                      </TextLink>
                    </>
                  ) : undefined,
              }))}
              decisions={[
                { id: "deny", label: "Deny" },
                { id: "approve", label: "Approve", primary: true },
              ]}
              onDecide={decide}
              status={<QueueStatus />}
              empty={
                <EmptyState
                  icon={<InboxIcon />}
                  title="Nothing waiting for you"
                  description="Requests from your agents show up here."
                />
              }
              linkAs={Link}
              maxSelection={BULK_CAP}
            />
            <RanOnTheirOwn />
          </>
        ) : (
          <History items={items} />
        )}
      </ListPage>
    </Tabs>
  );
}
