import type { ApprovalRequest } from "@shcallaway/approvals-protocol";
import {
  ActionBar,
  ActionMessage,
  Alert,
  AlertDescription,
  Button,
  DetailPage,
  MetaLine,
  Stack,
  TextLink,
  useAction,
  Timestamp,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "react-router-dom";

import { ArgsPreview } from "@/components/ArgsPreview";
import { Details } from "@/components/Details";
import { usePasskeyGate } from "@/components/PasskeyNotice";

import {
  ApprovalRequestSchema,
  DecisionResultSchema,
} from "../gen/schemas.gen";
import { ApiError, api, errorMessage } from "../lib/api";
import { requesterName, requestStatus, splitOperation } from "../lib/format";
import { assertFor } from "../lib/passkey";

function requestFacts(r: ApprovalRequest, server: string, pending: boolean) {
  return [
    { label: "Server", value: server },
    { label: "Rule", value: r.rule_label },
    pending && r.judge_reason !== null && r.judge_reason !== ""
      ? { label: "AI review", value: r.judge_reason }
      : null,
    { label: "Requested by", value: requesterName(r.requested_by) },
    { label: "Requested", value: <Timestamp value={r.created_at} /> },
    pending
      ? { label: "Expires", value: <Timestamp value={r.expires_at} /> }
      : null,
    {
      label: "Approval",
      value: r.passkey_required ? "Passkey" : "Tap",
    },
    r.decided_at === null
      ? null
      : { label: "Decided", value: <Timestamp value={r.decided_at} /> },
    r.read_only !== null
      ? { label: "Read only", value: r.read_only ? "Yes" : "No" }
      : null,
  ].filter((item) => item !== null);
}

function requestInternals(r: ApprovalRequest) {
  return [
    r.requested_by === requesterName(r.requested_by)
      ? null
      : { label: "Requester id", value: r.requested_by, code: true },
    r.client === null || r.client === ""
      ? null
      : { label: "Client", value: r.client, code: true },
    r.decision_via === null || r.decision_via === ""
      ? null
      : { label: "Decided via", value: r.decision_via, code: true },
    { label: "Args hash", value: r.args_hash, code: true },
  ];
}

export function RequestDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["request", id],
    queryFn: () =>
      api(`/requests/${encodeURIComponent(id)}`, ApprovalRequestSchema),
    refetchInterval: (query) =>
      query.state.data?.status === "approved" ||
      query.state.data?.status === "executing"
        ? 3_000
        : false,
  });

  const gate = usePasskeyGate(q.data?.passkey_required === true);
  // A dismissed passkey prompt is not an error: useAction shows nothing for it.
  // `decide` is hoisted; it runs only on click, after `r` is set.
  const approve = useAction(() => decide("approved"), {
    describe: errorMessage,
  });
  const deny = useAction(() => decide("denied"), { describe: errorMessage });

  if (q.isPending || q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <DetailPage
        title="Request"
        status={q.isPending ? "loading" : "error"}
        error={
          missing
            ? "This request doesn't exist."
            : "The request couldn’t be loaded."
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
  const r = q.data;
  if (r.batch_id !== null && r.batch_id !== "")
    return <Navigate to={`/b/${r.batch_id}`} replace />;
  const [server, op] = splitOperation(r.operation);
  const pending = r.status === "pending";
  const canWeb = r.methods.includes("web");

  async function decide(decision: "approved" | "denied") {
    try {
      const path = `/requests/${encodeURIComponent(id)}`;
      const assertion =
        decision === "approved" && r.passkey_required
          ? await assertFor(`${path}/options`)
          : undefined;
      await api(`${path}/decision`, DecisionResultSchema, {
        method: "POST",
        body: { decision, assertion },
      });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["request", id] }),
        queryClient.invalidateQueries({ queryKey: ["requests"] }),
      ]);
    }
  }

  const busy = approve.busy || deny.busy;
  const error = approve.error ?? deny.error;

  const facts = requestFacts(r, server, pending);

  return (
    <DetailPage title={op} state={requestStatus(r.status)} facts={facts}>
      <ArgsPreview value={r.args_preview} />
      <Details items={requestInternals(r)} />
      {pending && canWeb && (
        <Stack gap="sm">
          {gate.blocked && (
            <MetaLine
              items={[
                "Needs a passkey",
                <TextLink key="add" asChild>
                  <Link to="/passkeys">Add one</Link>
                </TextLink>,
              ]}
            />
          )}
          <ActionBar>
            <Button
              variant="outline"
              loading={deny.busy}
              disabled={busy}
              onClick={() => void deny.run()}
            >
              Deny
            </Button>
            <Button
              loading={approve.busy}
              disabled={busy || gate.blocked}
              onClick={() => void approve.run()}
            >
              Approve
            </Button>
          </ActionBar>
          <ActionMessage tone="error">{error}</ActionMessage>
        </Stack>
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
