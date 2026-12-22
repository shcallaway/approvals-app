import type {
  ApprovalBatch,
  ApprovalBatchItem,
} from "@shcallaway/approvals-protocol";
import {
  ActionBar,
  ActionMessage,
  Alert,
  AlertDescription,
  Badge,
  Inline,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Code,
  Field,
  DetailPage,
  SectionHeader,
  StatusLine,
  TextLink,
  useAction,
  Timestamp,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { ArgsPreview } from "@/components/ArgsPreview";
import { usePasskeyGate } from "@/components/PasskeyNotice";
import { RequestState } from "@/components/RequestState";

import { ApprovalBatchSchema, DecisionResultSchema } from "../gen/schemas.gen";
import { ApiError, api, errorMessage } from "../lib/api";
import { plural } from "../lib/format";
import { assertFor } from "../lib/passkey";

const selectable = (b: ApprovalBatch, i: ApprovalBatchItem) =>
  b.status === "pending" && i.gated && i.request_id !== null;

function BatchItem({
  batch,
  item,
  checked,
  onChecked,
}: {
  batch: ApprovalBatch;
  item: ApprovalBatchItem;
  checked: boolean;
  onChecked: (v: boolean) => void;
}) {
  const { judge } = item;
  const canSelect = selectable(batch, item);
  const id = `item-${item.index}`;
  const badges = (
    <>
      {judge?.verdict === "escalate" && (
        <Badge variant="secondary">AI flagged</Badge>
      )}
      {item.gated ? (
        item.strength === "strong" && <Badge variant="outline">Passkey</Badge>
      ) : (
        <Badge variant="outline">No approval needed</Badge>
      )}
      {batch.status !== "pending" && <RequestState status={item.status} />}
    </>
  );
  const notes = [
    judge !== null &&
    (judge.verdict === "escalate" || batch.status !== "pending")
      ? `AI review: ${judge.reason}`
      : null,
    item.gated ? item.rule_label : "Runs with the batch",
    item.ran_at === null ? null : (
      <>
        Ran <Timestamp value={item.ran_at} />
      </>
    ),
    item.is_error === true && item.status !== "skipped"
      ? "Returned an error"
      : null,
  ].filter((n) => n !== null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{item.operation}</CardTitle>
        <CardDescription>
          {[item.note, ...notes]
            .filter((n) => n !== null && n !== "")
            .map((n, i) => (
              <Fragment key={typeof n === "string" ? n : "ran"}>
                {i > 0 && " · "}
                {n}
              </Fragment>
            ))}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Inline>{badges}</Inline>
        {canSelect && (
          <Field label="Approve this item">
            <Checkbox
              id={id}
              checked={checked}
              onCheckedChange={(v) => {
                onChecked(v === true);
              }}
            />
          </Field>
        )}
        <ArgsPreview value={item.args_preview} />
        <p>
          Args hash <Code>{item.args_hash}</Code>
        </p>
      </CardContent>
    </Card>
  );
}

export function BatchDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const q = useQuery({
    queryKey: ["batch", id],
    queryFn: () =>
      api(`/batches/${encodeURIComponent(id)}`, ApprovalBatchSchema),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 3_000 : false,
  });
  const batch = q.data;

  // Everything gated starts selected; he unticks what he doesn't want.
  useEffect(() => {
    if (batch !== undefined && selected === null)
      setSelected(
        new Set(
          batch.items.flatMap((i) =>
            selectable(batch, i) && i.request_id !== null ? [i.request_id] : [],
          ),
        ),
      );
  }, [batch, selected]);

  const picked = selected ?? new Set<string>();
  const needsPasskey =
    batch?.items.some(
      (i) =>
        i.request_id !== null &&
        picked.has(i.request_id) &&
        i.strength === "strong",
    ) === true;
  const gate = usePasskeyGate(needsPasskey);
  // `decide` is hoisted; it runs only on click. A dismissed prompt shows nothing.
  const approve = useAction(() => decide("approved"), {
    describe: errorMessage,
  });
  const deny = useAction(() => decide("denied"), { describe: errorMessage });

  if (q.isPending || q.isError || batch === undefined) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <DetailPage
        title="Batch"
        status={q.isPending ? "loading" : "error"}
        error={
          missing
            ? "This batch doesn't exist."
            : "The batch couldn’t be loaded."
        }
        {...(missing
          ? {}
          : {
              onRetry: () => {
                void q.refetch();
              },
            })}
      />
    );
  }

  const pending = batch.status === "pending";
  const canWeb = batch.methods.includes("web");

  async function decide(decision: "approved" | "denied") {
    try {
      const path = `/batches/${encodeURIComponent(id)}`;
      const itemIds = [...picked];
      const assertion =
        decision === "approved" && needsPasskey
          ? await assertFor(`${path}/options`, { itemIds })
          : undefined;
      await api(`${path}/decision`, DecisionResultSchema, {
        method: "POST",
        body:
          decision === "approved"
            ? { decision, itemIds, assertion }
            : { decision },
      });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["batch", id] }),
        queryClient.invalidateQueries({ queryKey: ["requests"] }),
      ]);
    }
  }

  const toggle = (rid: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(rid);
    else next.delete(rid);
    setSelected(next);
  };

  const busy = approve.busy || deny.busy;
  const error = approve.error ?? deny.error;
  const facts = [
    {
      label: "Requested by",
      value:
        batch.client === null || batch.client === ""
          ? batch.requested_by
          : `${batch.requested_by} (${batch.client})`,
    },
    { label: "Requested", value: <Timestamp value={batch.created_at} /> },
    pending
      ? { label: "Expires", value: <Timestamp value={batch.expires_at} /> }
      : null,
    batch.decided_at === null
      ? null
      : {
          label: "Decided",
          value: (
            <>
              <Timestamp value={batch.decided_at} />
              {batch.decision_via === null || batch.decision_via === ""
                ? ""
                : ` via ${batch.decision_via}`}
            </>
          ),
        },
  ].filter((item) => item !== null);

  return (
    <DetailPage
      title={batch.title}
      meta={<RequestState status={batch.status} />}
      facts={facts}
    >
      {pending && batch.judge_flagged > 0 && (
        <StatusLine status="attention">
          AI review flagged {batch.judge_flagged} of {batch.gated_count}, so the
          batch waits for you
        </StatusLine>
      )}
      <section className="flex flex-col gap-3">
        <SectionHeader
          title={`${plural(batch.item_count, "item")}${
            pending ? ` · ${picked.size} of ${batch.gated_count} selected` : ""
          }`}
        />
        <div className="flex flex-col gap-3">
          {batch.items.map((item) => (
            <BatchItem
              key={item.index}
              batch={batch}
              item={item}
              checked={item.request_id !== null && picked.has(item.request_id)}
              onChecked={(v) => {
                if (item.request_id !== null) toggle(item.request_id, v);
              }}
            />
          ))}
        </div>
      </section>
      {pending && canWeb && (
        <div className="flex flex-col gap-3">
          {gate.blocked && (
            <p className="text-sm text-muted-foreground">
              Needs a passkey ·{" "}
              <TextLink asChild>
                <Link to="/passkeys">Add one</Link>
              </TextLink>
            </p>
          )}
          <ActionBar>
            <Button
              variant="outline"
              loading={deny.busy}
              disabled={busy}
              onClick={() => void deny.run()}
            >
              Deny all
            </Button>
            <Button
              loading={approve.busy}
              disabled={busy || picked.size === 0 || gate.blocked}
              onClick={() => void approve.run()}
            >
              Approve {picked.size}
            </Button>
          </ActionBar>
          <ActionMessage tone="error">{error}</ActionMessage>
        </div>
      )}
      {pending && !canWeb && (
        <Alert>
          <AlertDescription>
            Its policy allows deciding it only outside this app
          </AlertDescription>
        </Alert>
      )}
    </DetailPage>
  );
}
