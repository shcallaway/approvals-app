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
  DecisionQueue,
  EmptyState,
  ListPage,
  Page,
  ResourceList,
  SectionHeader,
  StatusLine,
  Tabs,
  TabsList,
  TabsTrigger,
  TextLink,
  Timestamp,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { InboxIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { useTurnOff } from "../components/AutoApprove";
import { ModeSection } from "../components/ModeSection";
import { BulkDecisionResultSchema } from "../gen/schemas.gen";
import { api } from "../lib/api";
import {
  countdown,
  MODE_TITLES,
  scopeLabel,
  useLiveMode,
  useNow,
  useRecentRequests,
} from "../lib/autoApprove";
import {
  plural,
  type RequestStatus,
  requestStatus,
  splitOperation,
} from "../lib/format";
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

/** The mode the queue is in, as one line under the title. */
function QueueStatus({
  live,
  error,
  turningOff,
  turnOff,
  changeMode,
}: {
  live: ReturnType<typeof useLiveMode>;
  error: string | null;
  turningOff: boolean;
  turnOff: () => void;
  changeMode: () => void;
}) {
  const { query, window, mode } = live;
  const passkeys = usePasskeys();
  const now = useNow(window !== null && window.expires_at !== null);
  if (query.data === undefined) return null;
  const enforcement = passkeys.data?.mode;
  if (enforcement === "shadow" || enforcement === "off") {
    return (
      <StatusLine status="attention">
        {enforcement === "shadow"
          ? "Shadow mode: gated calls are recorded and run normally"
          : "Approvals are off: policies aren't evaluated"}
      </StatusLine>
    );
  }
  if (window === null) {
    return (
      <StatusLine
        status="off"
        actions={[{ label: "Change", href: "/auto-approve" }]}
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
    <>
      <StatusLine
        status="ok"
        actions={[
          {
            label: turningOff ? "Turning off…" : "Turn off",
            disabled: turningOff,
            onClick: turnOff,
          },
          { label: "Change mode", onClick: changeMode },
        ]}
      >
        {MODE_TITLES[window.kind]} on · {scopeLabel(window.servers)}
        {left !== null && ` · ${countdown(left)} left`}
      </StatusLine>
      <ActionMessage tone="error">{error}</ActionMessage>
    </>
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
        <Button asChild variant="outline">
          <Link to="/passkeys">Add a passkey</Link>
        </Button>
      </AlertActions>
    </Alert>
  );
}

/** The one request row, in "Ran on their own" and in Recent alike. */
function requestRow(row: {
  id: string;
  kind: "batch" | "request";
  title: string;
  source: string;
  requestedBy: string;
  status: RequestStatus;
  at: string;
}) {
  return {
    id: `${row.kind}:${row.id}`,
    title: row.title,
    description: `${row.source} · ${row.requestedBy}`,
    status: requestStatus(row.status),
    timestamps: [{ at: row.at }],
    to: row.kind === "batch" ? `/b/${row.id}` : `/r/${row.id}`,
  };
}

function RanOnTheirOwn({ live }: { live: ReturnType<typeof useLiveMode> }) {
  const { query, window } = live;
  if (window === null || query.data === undefined) return null;
  const ran = [
    ...query.data.recent_batches
      .filter((b) => b.window_id === window.id)
      .map((row) => ({
        id: row.id,
        kind: "batch" as const,
        title: row.title,
        source: plural(row.items.length, "item"),
        requestedBy: row.requested_by,
        status: row.status,
        at: row.created_at,
      })),
    ...query.data.recent
      .filter((c) => c.window_id === window.id)
      .map((row) => ({
        id: row.id,
        kind: "request" as const,
        title: splitOperation(row.operation)[1],
        source: row.slug,
        requestedBy: row.requested_by,
        status: "done" as const,
        at: row.created_at,
      })),
  ].toSorted((a, b) => b.at.localeCompare(a.at));
  if (ran.length === 0) return null;
  return (
    <section>
      <SectionHeader
        title={`Ran on their own · ${ran.length}`}
        link={{ label: "See all", to: "?view=recent" }}
        linkAs={Link}
      />
      <ResourceList
        aria-label="Ran on their own"
        linkAs={Link}
        items={ran.slice(0, AUTO_RAN_PREVIEW_LIMIT).map(requestRow)}
      />
    </section>
  );
}

function historyItems(items: Item[]) {
  return items.map((item) =>
    requestRow({
      id: item.id,
      kind: item.kind,
      title: titleOf(item),
      source: sourceOf(item),
      requestedBy: item.requested_by,
      status: item.status,
      at: item.decided_at ?? item.created_at,
    }),
  );
}

function pageStatus(q: {
  isPending: boolean;
  isError: boolean;
}): "loading" | "error" | "ready" {
  if (q.isPending) return "loading";
  return q.isError ? "error" : "ready";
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
  const live = useLiveMode();
  const {
    turnOff,
    busy: turningOff,
    error: turnOffError,
  } = useTurnOff(live.window?.id);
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

  const tabs = {
    items: [
      { value: "pending", label: "Pending" },
      { value: "recent", label: "Recent" },
    ],
    value: view,
    onValueChange: (v: string) => {
      setParams(v === "recent" ? { view: "recent" } : {}, { replace: true });
    },
  };

  // The mode controls sit at the end of the queue; from History, go back to it first.
  function changeMode() {
    if (view === "recent") setParams({}, { replace: true });
    setTimeout(() => {
      document.getElementById("mode")?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  }

  const queueStatus = (
    <QueueStatus
      changeMode={changeMode}
      live={live}
      error={turnOffError}
      turningOff={turningOff}
      turnOff={() => void turnOff()}
    />
  );

  if (view === "recent") {
    return (
      <ListPage
        title="Approvals"
        meta={queueStatus}
        tabs={tabs}
        status={inboxStatus(q, items.length === 0)}
        error="Approvals couldn’t be loaded."
        onRetry={() => void q.refetch()}
        empty={{
          title: "No history",
          description: "Decided requests show up here.",
        }}
        linkAs={Link}
        aria-label="Recent approvals"
        items={historyItems(items)}
      />
    );
  }

  return (
    <Page
      title="Approvals"
      meta={queueStatus}
      status={pageStatus(q)}
      error="Approvals couldn’t be loaded."
      onRetry={() => void q.refetch()}
    >
      <Tabs value={tabs.value} onValueChange={tabs.onValueChange}>
        <TabsList aria-label="Approval history">
          {tabs.items.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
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
          meta: (
            <>
              {sourceOf(item)} · {item.requested_by} · expires{" "}
              <Timestamp value={item.expires_at} />
            </>
          ),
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
      <RanOnTheirOwn live={live} />
      <ModeSection live={live} />
    </Page>
  );
}
