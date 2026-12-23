import { SettingsPage } from "@shcallaway/gui";

import { ModeSection } from "../components/ModeSection";
import { useLiveMode } from "../lib/autoApprove";

/** How gated calls are decided: its own page, reached from the inbox's "Change mode". */
export function Mode() {
  const live = useLiveMode();
  return (
    <SettingsPage title="Approval mode">
      <ModeSection live={live} />
    </SettingsPage>
  );
}
