import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  EmptyCard,
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import type { Passkey, PasskeyList } from "../gen/api";
import { isUserCancel } from "../lib/action";
import { api, errorMessage } from "../lib/api";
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
    queryFn: () => api<PasskeyList>("/passkeys"),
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
      await api(`/passkeys/${encodeURIComponent(p.id)}/delete`, {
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
      <>
        <PageHeader title="Passkeys" />
        <PageStatus
          loading={q.isPending}
          error="Passkeys couldn’t be loaded."
          onRetry={() => void q.refetch()}
        />
      </>
    );
  const data = q.data;
  const unusable =
    data.passkeys.length > 0 && !data.passkeys.some((p) => usableHere(p.rp_id));

  return (
    <>
      <PageHeader title="Passkeys" description={MODE[data.mode]} />
      {unusable && (
        <Alert>
          <AlertDescription>
            None of your passkeys works on this site yet. Strong approvals and
            passkey or policy changes here need a passkey bound to {data.rp_id}.
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Your passkeys</CardTitle>
        </CardHeader>
        <CardContent>
          {data.passkeys.length === 0 ? (
            <EmptyCard title="No passkeys" />
          ) : (
            <ItemGroup className="gap-2">
              {data.passkeys.map((p) => (
                <Item key={p.id} variant="outline">
                  <ItemContent>
                    <ItemTitle>
                      {p.name}
                      {!usableHere(p.rp_id) && (
                        <Badge variant="outline">{p.rp_id}</Badge>
                      )}
                    </ItemTitle>
                    <ItemDescription>
                      Added {absolute(p.created_at)}
                      {p.last_used_at
                        ? ` · used ${relative(p.last_used_at)}`
                        : " · never used"}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRemoving(p)}
                    >
                      Remove
                    </Button>
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Add a passkey</CardTitle>
          <CardDescription>
            You'll confirm on this device.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-4 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <Field className="sm:max-w-xs">
              <FieldLabel htmlFor="passkey-name">New passkey name</FieldLabel>
              <Input
                id="passkey-name"
                value={name}
                maxLength={80}
                placeholder="iPhone"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <LoadingButton type="submit" loading={adding}>
              Add passkey
            </LoadingButton>
          </form>
          <ErrorText>{error}</ErrorText>
        </CardContent>
      </Card>
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove "{removing?.name ?? ""}"?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {data.passkeys.length === 1
                ? "It's your only passkey: strong approvals stop working until you add another."
                : "You'll confirm with a passkey first."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyRemove}
              onClick={(e) => {
                e.preventDefault();
                if (removing) void remove(removing);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
