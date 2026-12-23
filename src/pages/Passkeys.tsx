import {
  ActionMessage,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  FormActions,
  Input,
  isUserCancel,
  ResourceList,
  SettingsPage,
  SettingsSection,
  StatusLine,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Passkey, PasskeyList } from "../gen/api.gen";
import { PasskeyListSchema } from "../gen/schemas.gen";
import { api, errorMessage, send } from "../lib/api";
import { registerPasskey, stepUp, usableHere } from "../lib/passkey";

const MODE: Record<PasskeyList["mode"], string> = {
  enforce: "Required for strong approvals",
  shadow: "Checked but not required (shadow)",
  off: "Off",
};

const BROWSERS: Array<[RegExp, string]> = [
  [/Edg\//, "Edge"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: Array<[RegExp, string]> = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];

/** A name that tells passkeys apart when the person doesn't type one: "Chrome on Mac". */
function deviceName(): string {
  const ua = navigator.userAgent;
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? "Browser";
  const os = SYSTEMS.find(([re]) => re.test(ua))?.[1];
  return os === undefined ? browser : `${browser} on ${os}`;
}

/** Passkeys that share a name get "(1)", "(2)", oldest first, so they can be told apart. */
function labelled(passkeys: Passkey[]): Array<[Passkey, string]> {
  const sameName = (p: Passkey) =>
    passkeys
      .filter((o) => o.name === p.name)
      .toSorted((a, b) => a.created_at.localeCompare(b.created_at));
  return passkeys.map((p) => {
    const group = sameName(p);
    return [
      p,
      group.length < 2 ? p.name : `${p.name} (${group.indexOf(p) + 1})`,
    ];
  });
}

export function Passkeys() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["passkeys"],
    queryFn: () => api("/passkeys", PasskeyListSchema),
  });
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["passkeys"] });

  async function add() {
    setAdding(true);
    setError(null);
    try {
      await registerPasskey(name.trim() || deviceName());
      setName("");
      setDialogOpen(false);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setAdding(false);
      await refresh();
    }
  }

  async function remove(p: Passkey) {
    setError(null);
    try {
      const assertion = await stepUp("passkey-delete");
      await send(`/passkeys/${encodeURIComponent(p.id)}/delete`, {
        method: "POST",
        body: { assertion },
      });
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      await refresh();
    }
  }

  if (q.isPending || q.isError)
    return (
      <SettingsPage
        title="Passkeys"
        status={q.isPending ? "loading" : "error"}
        error="Passkeys couldn’t be loaded."
        onRetry={() => void q.refetch()}
      />
    );
  const data = q.data;
  const unusable =
    data.passkeys.length > 0 && !data.passkeys.some((p) => usableHere(p.rp_id));

  return (
    <SettingsPage
      title="Passkeys"
      description={MODE[data.mode]}
      action={
        <Button
          type="button"
          onClick={() => {
            setError(null);
            setDialogOpen(true);
          }}
        >
          Add passkey
        </Button>
      }
    >
      {unusable && (
        <StatusLine status="attention">
          None of your passkeys works on this site yet. Strong approvals and
          passkey or policy changes here need a passkey bound to {data.rp_id}.
        </StatusLine>
      )}
      <ActionMessage tone="error">{dialogOpen ? null : error}</ActionMessage>
      <SettingsSection title="Your passkeys">
        {data.passkeys.length === 0 ? (
          <EmptyState title="No passkeys" />
        ) : (
          <ResourceList
            aria-label="Your passkeys"
            items={labelled(data.passkeys).map(([p, title]) => ({
              id: p.id,
              title,
              ...(usableHere(p.rp_id)
                ? {}
                : { description: `Bound to ${p.rp_id}` }),
              timestamps: [
                { label: "Added", at: p.created_at },
                ...(p.last_used_at === null
                  ? []
                  : [{ label: "Last used", at: p.last_used_at }]),
              ],
              menu: [
                {
                  label: "Remove",
                  onSelect: () => void remove(p),
                  confirm: {
                    title: `Remove "${title}"?`,
                    description:
                      data.passkeys.length === 1
                        ? "It's your only passkey: strong approvals stop working until you add another."
                        : "You'll confirm with a passkey first.",
                    confirmLabel: "Remove",
                  },
                },
              ],
            }))}
          />
        )}
      </SettingsSection>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a passkey</DialogTitle>
            <DialogDescription>
              You'll confirm on this device.
            </DialogDescription>
          </DialogHeader>
          <form
            id="add-passkey"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <Field label="Name (optional)">
              <Input
                value={name}
                maxLength={80}
                placeholder={deviceName()}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </Field>
          </form>
          <ActionMessage tone="error">{error}</ActionMessage>
          <FormActions
            form="add-passkey"
            submitLabel="Add passkey"
            submitting={adding}
            onCancel={() => {
              setDialogOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </SettingsPage>
  );
}
