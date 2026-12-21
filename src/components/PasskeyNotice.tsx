import { Link } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TriangleAlertIcon } from "lucide-react";
import { usePasskeys } from "../lib/passkeys";

/**
 * Whether a strong approval can be given here: needs a passkey bound to this
 * site. `blocked` is false while the passkey list is still loading.
 */
export function usePasskeyGate(required: boolean) {
  const q = usePasskeys();
  const blocked =
    required && q.data !== undefined && q.data.passkeys.length === 0;
  return { blocked };
}

export function PasskeyNotice() {
  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertDescription>
        <p>
          This needs a passkey.{" "}
          <Link to="/passkeys" className="underline underline-offset-4">
            Add one first
          </Link>
          .
        </p>
      </AlertDescription>
    </Alert>
  );
}
