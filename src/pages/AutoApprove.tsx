import {
  ActionBar,
  ActionMessage,
  Alert,
  AlertActions,
  Badge,
  Button,
  Field,
  isUserCancel,
  Page,
  Select,
  SettingsSection,
  TextLink,
  ToggleGroup,
  ToggleGroupItem,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { LiveWindowStatus, useTurnOff } from "@/components/AutoApprove";
import { PasskeyNotice } from "@/components/PasskeyNotice";
import { ServerPicker } from "@/components/ServerPicker";

import type { AutoApproveState, AutoApproveWindow } from "../gen/api.gen";
import { AutoApproveStateSchema } from "../gen/schemas.gen";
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
    <Page
      title="Approval mode"
      description={
        <>
          Always asks you: Face ID actions and tools in{" "}
          <TextLink asChild>
            <Link to="/always-ask">Always ask me</Link>
          </TextLink>
          .
        </>
      }
      status={loadStatus(query)}
      error="Approval mode couldn’t be loaded."
      onRetry={() => void query.refetch()}
    >
      {query.data !== undefined && (
        <ModePicker state={query.data} window={live.window} />
      )}
    </Page>
  );
}

function loadStatus(q: {
  isPending: boolean;
  isError: boolean;
}): "loading" | "error" | "ready" {
  if (q.isPending) return "loading";
  return q.isError ? "error" : "ready";
}

/** The running window, with the one action that ends it. */
function LiveWindowSummary({
  window,
  busy,
  turningOff,
  turnOff,
  error,
}: {
  window: AutoApproveWindow;
  busy: boolean;
  turningOff: boolean;
  turnOff: () => Promise<void>;
  error: string | null;
}) {
  return (
    <Alert tone="info">
      <LiveWindowStatus window={window} />
      <AlertActions>
        <Button
          variant="outline"
          size="sm"
          loading={turningOff}
          disabled={busy}
          onClick={() => void turnOff()}
        >
          Turn off
        </Button>
      </AlertActions>
      <ActionMessage tone="error">{error}</ActionMessage>
    </Alert>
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
  const liveMode: Mode = window === null ? "manual" : window.kind;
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
  const noPasskey = passkeys.data?.passkeys.length === 0;

  const { servers } = state;
  const kind: WindowKind | null = mode === "manual" ? null : mode;
  const showingLive = mode === liveMode;
  const configuring = kind !== null && !showingLive;
  const chosen = new Set(
    kind === null ? [] : servers.filter((slug) => picked[kind].has(slug)),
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
    if (!configuring || needsServers || busy || turningOff || noPasskey) return;
    setBusy(true);
    setError(null);
    try {
      const assertion = await stepUp("auto-approve");
      // The gateway replaces the old window in the same transaction as saving.
      const next = await api("/auto-approve", AutoApproveStateSchema, {
        method: "POST",
        body: {
          kind,
          // The gateway stores [] as a wildcard, including future servers.
          // A selected list stays explicit even if it names every current server.
          servers: listed
            ? [...chosen].toSorted().map((slug) => ({ slug }))
            : [],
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

  const description = MODES.find((m) => m.mode === mode)?.description;

  return (
    <>
      <SettingsSection title="Mode">
        <ToggleGroup
          type="single"
          aria-label="Mode"
          value={mode}
          disabled={busy || turningOff}
          onValueChange={(value) => {
            const next = MODES.find((m) => m.mode === value);
            if (next === undefined) return;
            setError(null);
            if (next.mode === "manual") setDurationDraft(undefined);
            setMode(next.mode);
          }}
        >
          {MODES.map((m) => (
            <ToggleGroupItem key={m.mode} value={m.mode}>
              {MODE_TITLES[m.mode]}
              {liveMode === m.mode && <Badge size="sm">On</Badge>}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-sm text-muted-foreground">{description}</p>
        {configuring && (
          <Field label="Duration">
            <Select
              disabled={busy || turningOff}
              value={String(duration.seconds)}
              onChange={(e) => {
                setDurationDraft(e.target.value);
              }}
            >
              {DURATIONS.map(({ seconds, label }) => (
                <option key={String(seconds)} value={String(seconds)}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {mode === "ai" && !state.ai_live && (
          <p className="text-sm text-muted-foreground">
            The AI reviewer is in trial: it reviews every call, and all of them
            still ask you.
          </p>
        )}
      </SettingsSection>

      {window !== null && (
        <LiveWindowSummary
          window={window}
          busy={busy}
          turningOff={turningOff}
          turnOff={turnOff}
          error={turnOffError}
        />
      )}

      {configuring && (
        <>
          <SettingsSection title="Server scope">
            <ToggleGroup
              type="single"
              aria-label="Server scope"
              value={listed ? "selected" : "all"}
              disabled={busy || turningOff}
              onValueChange={(value) => {
                if (!value) return;
                setScope({
                  ...scope,
                  [kind]: value === "selected" ? "selected" : "all",
                });
              }}
            >
              <ToggleGroupItem value="all">
                All servers (including ones added later)
              </ToggleGroupItem>
              <ToggleGroupItem value="selected">
                Only these servers…
              </ToggleGroupItem>
            </ToggleGroup>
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
                  onChange={(next) => {
                    setPicked({ ...picked, [kind]: next });
                  }}
                />
              ))}
          </SettingsSection>

          {noPasskey && <PasskeyNotice />}

          <div className="flex flex-col gap-3">
            <ActionMessage tone="error">{error}</ActionMessage>
            {needsServers && servers.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Pick at least one server.
              </p>
            )}
            <ActionBar>
              <Button
                loading={busy}
                disabled={turningOff || needsServers || noPasskey}
                onClick={() => void turnOn()}
              >
                {window === null ? "Start" : `Switch to ${MODE_TITLES[mode]}`}{" "}
                (Face ID)
              </Button>
            </ActionBar>
          </div>
        </>
      )}
    </>
  );
}
