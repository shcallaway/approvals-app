import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LiveWindowStatus, useTurnOff } from "@/components/AutoApprove";
import { PasskeyNotice } from "@/components/PasskeyNotice";
import { ServerPicker } from "@/components/ServerPicker";
import {
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AutoApproveState, AutoApproveWindow } from "../gen/api";
import { isUserCancel } from "../lib/action";
import { api, errorMessage } from "../lib/api";
import {
  AUTO_APPROVE_KEY,
  DURATIONS,
  MODE_TITLES,
  type Mode,
  recentServers,
  useLiveMode,
  useRecentRequests,
  type WindowKind,
} from "../lib/autoApprove";
import { stepUp } from "../lib/passkey";
import { usePasskeys } from "../lib/passkeys";

const MODES: ReadonlyArray<{ mode: Mode; description: string }> = [
  { mode: "manual", description: "Every gated call asks you." },
  {
    mode: "ai",
    description: "Routine calls run on their own, risky ones ask you.",
  },
  {
    mode: "all",
    description: "Eligible calls run without review.",
  },
];

/** Pick how gated calls are decided: Manual, AI review, or Everything. */
export function AutoApprove() {
  const live = useLiveMode();
  const { query } = live;
  return (
    <>
      <PageHeader
        title="Approval mode"
        description={
          <>
            Always asks you: Face ID actions and tools in{" "}
            <Link to="/always-ask" className="underline underline-offset-4">
              Always ask me
            </Link>
            .
          </>
        }
      />
      {query.isPending || query.isError ? (
        <PageStatus
          loading={query.isPending}
          error="Approval mode couldn’t be loaded."
          onRetry={() => void query.refetch()}
        />
      ) : (
        <ModePicker state={query.data} window={live.window} />
      )}
    </>
  );
}

function ModePicker({
  state,
  window,
}: {
  state: AutoApproveState;
  window: AutoApproveWindow | null;
}) {
  const queryClient = useQueryClient();
  const passkeys = usePasskeys();
  const recent = useRecentRequests();
  const liveMode: Mode = window ? window.kind : "manual";
  // The selection starts on the live mode and snaps back to it when that changes
  // (a window ends or is turned off); only AI review and Everything can be drafts.
  const [mode, setMode] = useState<Mode>(liveMode);
  const lastLive = useRef(liveMode);
  useEffect(() => {
    if (lastLive.current === liveMode) return;
    lastLive.current = liveMode;
    setMode(liveMode);
  }, [liveMode]);
  // Each mode keeps its own server selection.
  const [picked, setPicked] = useState<Record<WindowKind, Set<string>>>({
    ai: new Set(),
    all: new Set(),
  });
  const [scope, setScope] = useState<Record<WindowKind, "all" | "selected">>({
    ai: "all",
    all: "all",
  });
  const [durationDraft, setDurationDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noPasskey =
    passkeys.data !== undefined && passkeys.data.passkeys.length === 0;

  const { servers } = state;
  const kind: WindowKind | null = mode === "manual" ? null : mode;
  const showingLive = mode === liveMode;
  const configuring = kind !== null && !showingLive;
  const chosen = new Set(
    kind ? servers.filter((slug) => picked[kind].has(slug)) : [],
  );
  const listed = kind !== null && scope[kind] === "selected";
  const needsServers = configuring && listed && chosen.size === 0;
  const duration =
    DURATIONS.find((d) =>
      durationDraft === undefined
        ? d.seconds === state.last_duration_seconds
        : String(d.seconds) === durationDraft,
    ) ?? DURATIONS[0];
  const {
    turnOff,
    busy: turningOff,
    error: turnOffError,
  } = useTurnOff(window?.id);

  async function turnOn() {
    if (
      !kind ||
      !configuring ||
      needsServers ||
      busy ||
      turningOff ||
      noPasskey
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const assertion = await stepUp("auto-approve");
      // The gateway replaces the old window in the same transaction as saving.
      const next = await api<AutoApproveState>("/auto-approve", {
        method: "POST",
        body: {
          kind,
          // The gateway stores [] as a wildcard, including future servers.
          // A selected list stays explicit even if it names every current server.
          servers: listed ? [...chosen].sort().map((slug) => ({ slug })) : [],
          duration_seconds: duration.seconds,
          assertion,
        },
      });
      await queryClient.cancelQueries({ queryKey: AUTO_APPROVE_KEY });
      queryClient.setQueryData(AUTO_APPROVE_KEY, next);
      setDurationDraft(undefined);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: AUTO_APPROVE_KEY });
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Mode</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RadioGroup
            aria-label="Mode"
            value={mode}
            disabled={busy || turningOff}
            onValueChange={(value) => {
              setError(null);
              if (value === "manual") setDurationDraft(undefined);
              setMode(value as Mode);
            }}
          >
            {MODES.map((m) => (
              <Label
                key={m.mode}
                htmlFor={`mode-${m.mode}`}
                className="flex items-start gap-3 rounded-lg border p-4 has-[[data-state=checked]]:border-primary"
              >
                <RadioGroupItem
                  value={m.mode}
                  id={`mode-${m.mode}`}
                  className="mt-0.5"
                />
                <div className="flex flex-1 flex-col gap-1">
                  <span className="font-medium">{MODE_TITLES[m.mode]}</span>
                  <span className="text-sm font-normal text-muted-foreground">
                    {m.description}
                  </span>
                </div>
                {liveMode === m.mode && <Badge>On</Badge>}
              </Label>
            ))}
          </RadioGroup>
          {configuring && (
            <Field className="sm:max-w-xs">
              <FieldLabel htmlFor="duration">Duration</FieldLabel>
              <Select
                disabled={busy || turningOff}
                value={String(duration.seconds)}
                onValueChange={setDurationDraft}
              >
                <SelectTrigger id="duration" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DURATIONS.map(({ seconds, label }) => (
                    <SelectItem key={String(seconds)} value={String(seconds)}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {mode === "ai" && !state.ai_live && (
            <p className="text-sm text-muted-foreground">
              The AI reviewer is in trial: it reviews every call, and all of
              them still ask you.
            </p>
          )}
        </CardContent>
      </Card>

      {window && (
        <Alert>
          <LiveWindowStatus window={window} />
          <div className="col-start-2 mt-2 flex flex-col gap-2">
            <div>
              <LoadingButton
                variant="outline"
                size="sm"
                loading={turningOff}
                disabled={busy}
                onClick={() => void turnOff()}
              >
                Turn off
              </LoadingButton>
            </div>
            <ErrorText>{turnOffError}</ErrorText>
          </div>
        </Alert>
      )}

      {configuring && kind && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Server scope</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <RadioGroup
                aria-label="Server scope"
                value={listed ? "selected" : "all"}
                disabled={busy || turningOff}
                onValueChange={(value) =>
                  setScope({
                    ...scope,
                    [kind]: value === "selected" ? "selected" : "all",
                  })
                }
              >
                <div className="flex items-center gap-3">
                  <RadioGroupItem value="all" id="scope-all" />
                  <Label htmlFor="scope-all">
                    All servers (including ones added later)
                  </Label>
                </div>
                <div className="flex items-center gap-3">
                  <RadioGroupItem value="selected" id="scope-selected" />
                  <Label htmlFor="scope-selected">Only these servers…</Label>
                </div>
              </RadioGroup>
              {listed &&
                (servers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No servers are available to select.
                  </p>
                ) : (
                  <ServerPicker
                    key={kind}
                    servers={servers}
                    recent={recentServers(recent.data, state)}
                    picked={chosen}
                    onChange={(next) => setPicked({ ...picked, [kind]: next })}
                  />
                ))}
            </CardContent>
          </Card>

          {noPasskey && <PasskeyNotice />}

          <Card>
            <CardFooter className="flex flex-col items-stretch gap-3">
              <ErrorText>{error}</ErrorText>
              {needsServers && servers.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  Pick at least one server.
                </p>
              )}
              <LoadingButton
                size="lg"
                loading={busy}
                disabled={turningOff || needsServers || noPasskey}
                onClick={() => void turnOn()}
              >
                {window ? `Switch to ${MODE_TITLES[mode]}` : "Start"} (Face ID)
              </LoadingButton>
            </CardFooter>
          </Card>
        </>
      )}
    </>
  );
}
