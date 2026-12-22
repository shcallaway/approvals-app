import {
  ActionMessage,
  Alert,
  AlertDescription,
  Button,
  EmptyState,
  ResourceList,
  SettingsPage,
  SettingsSection,
  StatusLine,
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

  const off = browser.state === "off" ? browser : null;
  const turnOn =
    off === null ? undefined : (
      <Button
        loading={busy === "enable"}
        disabled={busy !== null}
        onClick={() => void run("enable", () => enablePush(off))}
      >
        Turn on notifications
      </Button>
    );

  return (
    <SettingsPage
      title="Notifications"
      {...(turnOn === undefined ? {} : { action: turnOn })}
    >
      <SettingsSection title="This browser">
        {browser.state === "on" || browser.state === "off" ? (
          <StatusLine
            status={browser.state === "on" ? "ok" : "off"}
            {...(browser.state === "on"
              ? {
                  actions: [
                    {
                      label: busy === "test" ? "Sending…" : "Send test",
                      disabled: busy !== null,
                      onClick: () =>
                        void run("test", async () => {
                          const result = await sendTestPush(browser.sub);
                          if ((result.removed ?? 0) > 0)
                            throw new Error(
                              "This subscription expired. Turn notifications on again.",
                            );
                          if ((result.sent ?? 0) === 0)
                            throw new Error("The test couldn’t be delivered.");
                          setNote("Test sent.");
                        }),
                    },
                    {
                      label: busy === "disable" ? "Turning off…" : "Turn off",
                      disabled: busy !== null,
                      onClick: () =>
                        void run("disable", () => disablePush(browser.sub)),
                    },
                  ],
                }
              : {})}
          >
            {browser.state === "on"
              ? "Notifications are on in this browser"
              : "Notifications are off in this browser"}
          </StatusLine>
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
          <ResourceList
            aria-label="Devices"
            items={devices.map((device) => ({
              id: device.fingerprint,
              title: device.label,
              description:
                current === device.fingerprint
                  ? "This browser"
                  : "Another device",
              timestamps: [{ label: "Added", at: device.created_at }],
            }))}
          />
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
