import {
  ActionMessage,
  Alert,
  AlertDescription,
  Badge,
  Button,
  DataList,
  DataListItem,
  EmptyState,
  ListRow,
  ListRowActions,
  ListRowContent,
  ListRowDescription,
  ListRowTitle,
  SettingsPage,
  SettingsSection,
} from "@shcallaway/gui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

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
      <SettingsPage
        title="Notifications"
        status={settings.isPending ? "loading" : "error"}
        error="Notification settings couldn’t be loaded."
        onRetry={() => void settings.refetch()}
      />
    );

  return (
    <SettingsPage title="Notifications">
      <SettingsSection title="This browser">
        {browser.state === "on" || browser.state === "off" ? (
          <DataList>
            <DataListItem>
              <ListRow interactive={false}>
                <ListRowContent>
                  <ListRowTitle>
                    <Badge
                      variant={browser.state === "on" ? "default" : "outline"}
                    >
                      {browser.state === "on" ? "On" : "Off"}
                    </Badge>
                  </ListRowTitle>
                </ListRowContent>
                <ListRowActions>
                  {browser.state === "on" ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busy === "test"}
                        disabled={busy !== null}
                        onClick={() =>
                          void run("test", async () => {
                            const result = await sendTestPush(browser.sub);
                            if ((result.removed ?? 0) > 0)
                              throw new Error(
                                "This subscription expired. Turn notifications on again.",
                              );
                            if ((result.sent ?? 0) === 0)
                              throw new Error(
                                "The test couldn’t be delivered.",
                              );
                            setNote("Test sent.");
                          })
                        }
                      >
                        Send test
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={busy === "disable"}
                        disabled={busy !== null}
                        onClick={() =>
                          void run("disable", () => disablePush(browser.sub))
                        }
                      >
                        Turn off
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      loading={busy === "enable"}
                      disabled={busy !== null}
                      onClick={() =>
                        void run("enable", () => enablePush(browser))
                      }
                    >
                      Turn on notifications
                    </Button>
                  )}
                </ListRowActions>
              </ListRow>
            </DataListItem>
          </DataList>
        ) : (
          <Guidance state={browser.state} />
        )}
        <ActionMessage tone="notice">{note}</ActionMessage>
        <ActionMessage tone="error">{error}</ActionMessage>
      </SettingsSection>
      <SettingsSection title="Devices">
        {devices.length === 0 ? (
          <EmptyState title="No devices are registered." />
        ) : (
          <DataList>
            {devices.map((device) => (
              <DataListItem key={device.fingerprint}>
                <ListRow interactive={false}>
                  <ListRowContent>
                    <ListRowTitle>
                      {device.label}
                      {current === device.fingerprint && (
                        <Badge variant="secondary">This browser</Badge>
                      )}
                    </ListRowTitle>
                    <ListRowDescription>
                      Added {dateFormat.format(new Date(device.created_at))}
                    </ListRowDescription>
                  </ListRowContent>
                </ListRow>
              </DataListItem>
            ))}
          </DataList>
        )}
      </SettingsSection>
    </SettingsPage>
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
    <EmptyState
      title={
        state === "unsupported"
          ? "This browser can’t receive push notifications."
          : "Push notifications aren’t set up yet."
      }
    />
  );
}
