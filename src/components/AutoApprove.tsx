import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { AutoApproveState } from "../gen/api.gen";
import { errorMessage, send } from "../lib/api";
import { AUTO_APPROVE_KEY } from "../lib/autoApprove";

/** Turns a running window off; the Approvals status line and the mode section share it. */
export function useTurnOff(windowId: string | undefined) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);

  async function turnOff() {
    if (windowId === undefined || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await send(`/auto-approve/${windowId}/revoke`, { method: "POST" });
      await queryClient.cancelQueries({ queryKey: AUTO_APPROVE_KEY });
      queryClient.setQueryData<AutoApproveState>(AUTO_APPROVE_KEY, (state) =>
        state?.window?.id === windowId ? { ...state, window: null } : state,
      );
      void queryClient.invalidateQueries({ queryKey: AUTO_APPROVE_KEY });
    } catch (err) {
      setFailure({ id: windowId, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return {
    turnOff,
    busy,
    error: failure !== null && failure.id === windowId ? failure.message : null,
  };
}
