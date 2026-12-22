import {
  ActionMessage,
  ChoiceGroup,
  Field,
  FormActions,
  isUserCancel,
  LoadingState,
  Select,
  SettingsSection,
  TextLink,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { useTurnOff } from "@/components/AutoApprove";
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
  type useLiveMode,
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

/** How gated calls are decided: Manual, AI review, or Everything. Global, not per server. */
export function ModeSection({
  live,
}: {
  live: ReturnType<typeof useLiveMode>;
}) {
  const { query } = live;
  const { hash } = useLocation();
  const loaded = query.data !== undefined;
  // Old /auto-approve links land here as /#mode.
  useEffect(() => {
    if (hash === "#mode" && loaded)
      document.getElementById("mode")?.scrollIntoView();
  }, [hash, loaded]);
  return (
    <SettingsSection
      id="mode"
      title="Approval mode"
      description={
        <>
          Always asks you: Face ID actions and tools set to always ask on a{" "}
          <TextLink asChild>
            <Link to="/servers">server</Link>
          </TextLink>
          .
        </>
      }
    >
      {query.isPending && <LoadingState />}
      {query.isError && (
        <ActionMessage tone="error">
          Approval mode couldn’t be loaded.
        </ActionMessage>
      )}
      {query.data !== undefined && (
        <ModePicker state={query.data} window={live.window} />
      )}
    </SettingsSection>
  );
}

function ServerScope({
  kind,
  disabled,
  listed,
  servers,
  recent,
  chosen,
  onScope,
  onPick,
}: {
  kind: WindowKind;
  disabled: boolean;
  listed: boolean;
  servers: string[];
  recent: string[];
  chosen: ReadonlySet<string>;
  onScope: (value: "all" | "selected") => void;
  onPick: (next: Set<string>) => void;
}) {
  return (
    <>
      <Field label="Servers">
        <ChoiceGroup
          aria-label="Server scope"
          value={listed ? "selected" : "all"}
          disabled={disabled}
          onValueChange={(value) => {
            onScope(value === "selected" ? "selected" : "all");
          }}
          options={[
            {
              value: "all",
              label: "All servers",
              description: "Including ones added later.",
            },
            { value: "selected", label: "Only these servers" },
          ]}
        />
      </Field>
      {listed &&
        (servers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No servers are available to select.
          </p>
        ) : (
          <ServerPicker
            key={kind}
            servers={servers}
            recent={recent}
            picked={chosen}
            onChange={onPick}
          />
        ))}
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
  const { busy: turningOff } = useTurnOff(window?.id);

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

  return (
    <>
      <>
        <Field label="Mode">
          <ChoiceGroup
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
            options={MODES.map((m) => ({
              value: m.mode,
              label:
                liveMode === m.mode
                  ? `${MODE_TITLES[m.mode]} (on now)`
                  : MODE_TITLES[m.mode],
              description: m.description,
            }))}
          />
        </Field>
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
      </>

      {configuring && (
        <>
          <ServerScope
            kind={kind}
            disabled={busy || turningOff}
            listed={listed}
            servers={servers}
            recent={recentServers(recent.data, state)}
            chosen={chosen}
            onScope={(value) => {
              setScope({ ...scope, [kind]: value });
            }}
            onPick={(next) => {
              setPicked({ ...picked, [kind]: next });
            }}
          />

          {noPasskey && <PasskeyNotice />}

          <div className="flex flex-col gap-3">
            <ActionMessage tone="error">{error}</ActionMessage>
            {needsServers && servers.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Pick at least one server.
              </p>
            )}
            <FormActions
              submitLabel={`${window === null ? "Start" : `Switch to ${MODE_TITLES[mode]}`} (Face ID)`}
              submitting={busy}
              submitDisabled={turningOff || needsServers || noPasskey}
              onSubmit={() => void turnOn()}
            />
          </div>
        </>
      )}
    </>
  );
}
