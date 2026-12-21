import type {
  ApprovalBatch,
  ApprovalBatchItem,
  DecisionResult,
} from "@shcallaway/approvals-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArgsPreview } from "@/components/ArgsPreview";
import { Facts } from "@/components/Facts";
import { usePasskeyGate } from "@/components/PasskeyNotice";
import {
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { useAction } from "../lib/action";
import { ApiError, api } from "../lib/api";
import { absolute, plural, relative, statusBadge } from "../lib/format";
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
  onChecked(v: boolean): void;
}) {
  const canSelect = selectable(batch, item);
  const id = `item-${item.index}`;
  const [itemText, itemVariant] = statusBadge(item.status);
  return (
    <Item variant="outline" className="items-start">
      <ItemMedia>
        {canSelect ? (
          <Checkbox
            id={id}
            checked={checked}
            onCheckedChange={(v) => onChecked(v === true)}
            aria-label={`Approve item ${item.index}`}
          />
        ) : (
          <span className="w-4 text-center text-xs text-muted-foreground tabular-nums">
            {item.index}
          </span>
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="flex-wrap">
          <label htmlFor={canSelect ? id : undefined} className="break-all">
            {item.operation}
          </label>
          {item.judge?.verdict === "escalate" && (
            <Badge variant="secondary">AI flagged</Badge>
          )}
          {item.gated ? (
            item.strength === "strong" && (
              <Badge variant="outline">Passkey</Badge>
            )
          ) : (
            <Badge variant="outline">No approval needed</Badge>
          )}
        </ItemTitle>
        {item.note && <ItemDescription>{item.note}</ItemDescription>}
        {item.judge?.verdict === "escalate" && (
          <ItemDescription>AI review: {item.judge.reason}</ItemDescription>
        )}
        {item.judge?.verdict === "approve" && batch.status !== "pending" && (
          <ItemDescription>AI review: {item.judge.reason}</ItemDescription>
        )}
        <ItemDescription>
          {item.gated ? item.rule_label : "Runs with the batch"}
          {item.ran_at ? ` · ran ${relative(item.ran_at)}` : ""}
          {item.is_error && item.status !== "skipped"
            ? " · returned an error"
            : ""}
        </ItemDescription>
        <ArgsPreview value={item.args_preview} />
        <ItemDescription>
          Args hash{" "}
          <code className="font-mono break-all">{item.args_hash}</code>
        </ItemDescription>
      </ItemContent>
      {batch.status !== "pending" && (
        <ItemActions>
          <Badge variant={itemVariant}>{itemText}</Badge>
        </ItemActions>
      )}
    </Item>
  );
}

export function BatchDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const q = useQuery({
    queryKey: ["batch", id],
    queryFn: () => api<ApprovalBatch>(`/batches/${encodeURIComponent(id)}`),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 3_000 : false,
  });
  const batch = q.data;

  // Everything gated starts selected; he unticks what he doesn't want.
  useEffect(() => {
    if (batch && selected === null)
      setSelected(
        new Set(
          batch.items
            .filter((i) => selectable(batch, i))
            .map((i) => i.request_id as string),
        ),
      );
  }, [batch, selected]);

  const picked = selected ?? new Set<string>();
  const needsPasskey = Boolean(
    batch?.items.some(
      (i) =>
        i.request_id && picked.has(i.request_id) && i.strength === "strong",
    ),
  );
  const gate = usePasskeyGate(needsPasskey);
  // `decide` is hoisted; it runs only on click. A dismissed prompt shows nothing.
  const approve = useAction(() => decide("approved"));
  const deny = useAction(() => decide("denied"));

  if (q.isPending || q.isError || !batch) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        <PageHeader title="Batch" />
        <PageStatus
          loading={q.isPending}
          error={
            missing
              ? "This batch doesn't exist."
              : "The batch couldn’t be loaded."
          }
          onRetry={missing ? undefined : () => void q.refetch()}
        />
      </>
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
      await api<DecisionResult>(`${path}/decision`, {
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

  const [statusText, statusVariant] = statusBadge(batch.status);
  const busy = approve.busy || deny.busy;
  const error = approve.error ?? deny.error;
  return (
    <>
      <PageHeader
        title={batch.title}
        description={<Badge variant={statusVariant}>{statusText}</Badge>}
      />
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Facts
            items={[
              {
                label: "Requested by",
                value: batch.client
                  ? `${batch.requested_by} (${batch.client})`
                  : batch.requested_by,
              },
              { label: "Requested", value: absolute(batch.created_at) },
              pending
                ? { label: "Expires", value: relative(batch.expires_at) }
                : null,
              batch.decided_at
                ? {
                    label: "Decided",
                    value: `${absolute(batch.decided_at)}${batch.decision_via ? ` via ${batch.decision_via}` : ""}`,
                  }
                : null,
            ].filter((item) => item !== null)}
          />
        </CardContent>
      </Card>
      {pending && batch.judge_flagged > 0 && (
        <Alert>
          <TriangleAlertIcon />
          <AlertDescription>
            AI review flagged {batch.judge_flagged} of {batch.gated_count}, so
            the batch waits for you
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            {plural(batch.item_count, "item")}
            {pending
              ? ` · ${picked.size} of ${batch.gated_count} selected`
              : ""}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ItemGroup className="gap-3">
            {batch.items.map((item) => (
              <BatchItem
                key={item.index}
                batch={batch}
                item={item}
                checked={item.request_id ? picked.has(item.request_id) : false}
                onChecked={(v) => item.request_id && toggle(item.request_id, v)}
              />
            ))}
          </ItemGroup>
        </CardContent>
        {pending && canWeb && (
          <CardFooter className="flex flex-col items-stretch gap-3">
            <ErrorText>{error}</ErrorText>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {gate.blocked && (
                <span className="mr-auto text-sm text-muted-foreground">
                  Needs a passkey ·{" "}
                  <Link to="/passkeys" className="underline underline-offset-4">
                    Add one
                  </Link>
                </span>
              )}
              <LoadingButton
                variant="outline"
                loading={deny.busy}
                disabled={busy}
                onClick={() => void deny.run()}
              >
                Deny all
              </LoadingButton>
              <LoadingButton
                loading={approve.busy}
                disabled={busy || picked.size === 0 || gate.blocked}
                onClick={() => void approve.run()}
              >
                Approve {picked.size}
              </LoadingButton>
            </div>
          </CardFooter>
        )}
      </Card>
      {pending && !canWeb && (
        <Alert>
          <AlertDescription>
            Its policy allows deciding it only outside this app
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
