import { useCallback, useRef, useState } from "react";
import { errorMessage } from "./api";

/** A dismissed passkey prompt is not an error. */
export function isUserCancel(error: unknown): boolean {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  return name === "NotAllowedError" || name === "AbortError";
}

/** Runs an async action with busy and error state; a cancelled prompt shows nothing. */
export function useAction(action: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(action);
  latest.current = action;
  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      return await latest.current();
    } catch (err) {
      if (!isUserCancel(err)) setError(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { run, busy, error };
}
