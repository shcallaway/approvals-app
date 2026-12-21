import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  EmptyCard,
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { errorMessage } from "../lib/api";
import {
  disablePush,
  enablePush,
  isIOS,
  readPushSettings,
  sendTestPush,
} from "../lib/push";

type Busy = "enable" | "disable" | "test";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function Notifications() {
  const settings = useQuery({
    queryKey: ["push-settings"],
    queryFn: readPushSettings,
  });
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function run(kind: Busy, action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      await settings.refetch();
      setBusy(null);
    }
  }

  const { browser, devices } = settings.data ?? {};
  const current = browser?.state === "on" ? browser.fingerprint : null;

  if (settings.isPending || settings.isError || !browser || !devices)
    return (
      <>
        <PageHeader title="Notifications" />
        <PageStatus
          loading={settings.isPending}
          error="Notification settings couldn’t be loaded."
          onRetry={() => void settings.refetch()}
        />
      </>
    );

  return (
    <>
      <PageHeader title="Notifications" />
      <Card>
        <CardHeader>
          <CardTitle>This browser</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {browser.state === "on" || browser.state === "off" ? (
            <Item variant="outline">
              <ItemContent>
                <ItemTitle>
                  <Badge
                    variant={browser.state === "on" ? "default" : "outline"}
                  >
                    {browser.state === "on" ? "On" : "Off"}
                  </Badge>
                </ItemTitle>
              </ItemContent>
              <ItemActions>
                {browser.state === "on" ? (
                  <>
                    <LoadingButton
                      variant="ghost"
                      size="sm"
                      loading={busy === "test"}
                      disabled={busy !== null}
                      onClick={() =>
                        void run("test", async () => {
                          const result = await sendTestPush(browser.sub);
                          if (result.removed)
                            throw new Error(
                              "This subscription expired. Turn notifications on again.",
                            );
                          if (!result.sent)
                            throw new Error("The test couldn’t be delivered.");
                          setNote("Test sent.");
                        })
                      }
                    >
                      Send test
                    </LoadingButton>
                    <LoadingButton
                      variant="secondary"
                      size="sm"
                      loading={busy === "disable"}
                      disabled={busy !== null}
                      onClick={() =>
                        void run("disable", () => disablePush(browser.sub))
                      }
                    >
                      Turn off
                    </LoadingButton>
                  </>
                ) : (
                  <LoadingButton
                    size="sm"
                    loading={busy === "enable"}
                    disabled={busy !== null}
                    onClick={() =>
                      void run("enable", () => enablePush(browser))
                    }
                  >
                    Turn on notifications
                  </LoadingButton>
                )}
              </ItemActions>
            </Item>
          ) : (
            <Guidance state={browser.state} />
          )}
          {note && (
            <p role="status" className="text-sm text-muted-foreground">
              {note}
            </p>
          )}
          <ErrorText>{error}</ErrorText>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Devices</CardTitle>
        </CardHeader>
        <CardContent>
          {devices.length === 0 ? (
            <EmptyCard title="No devices are registered." />
          ) : (
            <ItemGroup className="gap-2">
              {devices.map((device) => (
                <Item key={device.fingerprint} variant="outline">
                  <ItemContent>
                    <ItemTitle>
                      {device.label}
                      {current === device.fingerprint && (
                        <Badge variant="secondary">This browser</Badge>
                      )}
                    </ItemTitle>
                    <ItemDescription>
                      Added {dateFormat.format(new Date(device.created_at))}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Guidance({
  state,
}: {
  state: "needs-install" | "blocked" | "unsupported" | "unavailable";
}) {
  if (state === "needs-install")
    return (
      <Alert>
        <AlertDescription>
          In Safari, tap Share, then Add to Home Screen. Open Approvals from the
          new icon to turn on notifications.
        </AlertDescription>
      </Alert>
    );
  if (state === "blocked")
    return (
      <Alert>
        <AlertDescription>
          {isIOS()
            ? "To allow notifications, open Settings, then Notifications, then Approvals."
            : "Notifications are blocked. Allow them in this browser’s site settings for Approvals."}
        </AlertDescription>
      </Alert>
    );
  return (
    <EmptyCard
      title={
        state === "unsupported"
          ? "This browser can’t receive push notifications."
          : "Push notifications aren’t set up yet."
      }
    />
  );
}
