import {
  ActionMessage,
  Button,
  EmptyState,
  Field,
  FormGrid,
  FormGridActions,
  FormGridItem,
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
    <SettingsPage title="Passkeys" description={MODE[data.mode]}>
      {unusable && (
        <StatusLine status="attention">
          None of your passkeys works on this site yet. Strong approvals and
          passkey or policy changes here need a passkey bound to {data.rp_id}.
        </StatusLine>
      )}
      <SettingsSection title="Your passkeys">
        {data.passkeys.length === 0 ? (
          <EmptyState title="No passkeys" />
        ) : (
          <ResourceList
            aria-label="Your passkeys"
            items={data.passkeys.map((p) => ({
              id: p.id,
              title: p.name,
              description: `${
                usableHere(p.rp_id) ? "" : `${p.rp_id} · `
              }Added ${absolute(p.created_at)}${
                p.last_used_at === null
                  ? " · never used"
                  : ` · used ${relative(p.last_used_at)}`
              }`,
              menu: [
                {
                  label: "Remove",
                  onSelect: () => void remove(p),
                  confirm: {
                    title: `Remove "${p.name}"?`,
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
    </SettingsPage>
  );
}
