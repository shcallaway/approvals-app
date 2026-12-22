import {
  ActionMessage,
  Badge,
  Button,
  ConfirmDialog,
  DataList,
  DataListItem,
  EmptyState,
  Field,
  FormGrid,
  FormGridActions,
  FormGridItem,
  Input,
  isUserCancel,
  ListRow,
  ListRowActions,
  ListRowContent,
  ListRowDescription,
  ListRowTitle,
  SettingsPage,
  SettingsSection,
  StatusLine,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Passkey, PasskeyList } from "../gen/api.gen";
import { PasskeyListSchema } from "../gen/schemas.gen";
import { api, errorMessage, send } from "../lib/api";
import { absolute, relative } from "../lib/format";
import { registerPasskey, stepUp, usableHere } from "../lib/passkey";

const MODE: Record<PasskeyList["mode"], string> = {
  enforce: "Required for strong approvals",
  shadow: "Checked but not required (shadow)",
  off: "Off",
};

export function Passkeys() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["passkeys"],
    queryFn: () => api("/passkeys", PasskeyListSchema),
  });
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const [busyRemove, setBusyRemove] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["passkeys"] });

  async function add() {
    setAdding(true);
    setError(null);
    try {
      await registerPasskey(name.trim() || "Passkey");
      setName("");
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setAdding(false);
      await refresh();
    }
  }

  async function remove(p: Passkey) {
    setBusyRemove(true);
    setError(null);
    try {
      const assertion = await stepUp("passkey-delete");
      await send(`/passkeys/${encodeURIComponent(p.id)}/delete`, {
        method: "POST",
        body: { assertion },
      });
      setRemoving(null);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      setRemoving(null);
    } finally {
      setBusyRemove(false);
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
    <SettingsPage title="Passkeys" description={MODE[data.mode]}>
      {unusable && (
        <StatusLine tone="warning">
          None of your passkeys works on this site yet. Strong approvals and
          passkey or policy changes here need a passkey bound to {data.rp_id}.
        </StatusLine>
      )}
      <SettingsSection title="Your passkeys">
        {data.passkeys.length === 0 ? (
          <EmptyState title="No passkeys" />
        ) : (
          <DataList>
            {data.passkeys.map((p) => (
              <DataListItem key={p.id}>
                <ListRow interactive={false}>
                  <ListRowContent>
                    <ListRowTitle>
                      {p.name}
                      {!usableHere(p.rp_id) && (
                        <Badge variant="outline">{p.rp_id}</Badge>
                      )}
                    </ListRowTitle>
                    <ListRowDescription>
                      Added {absolute(p.created_at)}
                      {p.last_used_at === null
                        ? " · never used"
                        : ` · used ${relative(p.last_used_at)}`}
                    </ListRowDescription>
                  </ListRowContent>
                  <ListRowActions>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRemoving(p);
                      }}
                    >
                      Remove
                    </Button>
                  </ListRowActions>
                </ListRow>
              </DataListItem>
            ))}
          </DataList>
        )}
      </SettingsSection>
      <SettingsSection
        title="Add a passkey"
        description="You'll confirm on this device."
      >
        <FormGrid
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <FormGridItem span="compact">
            <Field label="New passkey name">
              <Input
                value={name}
                maxLength={80}
                placeholder="iPhone"
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </Field>
          </FormGridItem>
          <FormGridActions alignFrom="sm">
            <Button type="submit" loading={adding}>
              Add passkey
            </Button>
          </FormGridActions>
        </FormGrid>
        <ActionMessage tone="error">{error}</ActionMessage>
      </SettingsSection>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={`Remove "${removing?.name ?? ""}"?`}
        description={
          data.passkeys.length === 1
            ? "It's your only passkey: strong approvals stop working until you add another."
            : "You'll confirm with a passkey first."
        }
        confirmLabel="Remove"
        destructive
        loading={busyRemove}
        onConfirm={() => {
          if (removing) void remove(removing);
        }}
      />
    </SettingsPage>
  );
}
