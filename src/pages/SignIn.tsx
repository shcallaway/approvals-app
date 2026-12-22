import { ActionMessage, AuthScreen, Button } from "@shcallaway/gui";
import { InboxIcon } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";

import { signInUrl } from "../lib/api";

const ERRORS: Record<string, string> = {
  denied: "This account isn't allowed to use Approvals.",
  state: "The sign-in link expired. Try again.",
  exchange: "Sign-in failed. Try again.",
  provider: "Sign-in failed. Try again.",
};

function signInMessage(
  authError: string | null,
  unavailable: boolean,
): string | null {
  if (authError !== null && authError !== "")
    return ERRORS[authError] ?? ERRORS.provider ?? null;
  return unavailable ? "Approvals is unreachable right now." : null;
}

/** The sign-in page: one button. */
export function SignIn({
  label = "Continue with SSO",
  unavailable = false,
}: {
  label?: string | undefined;
  unavailable?: boolean;
}) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const authError = params.get("auth_error");
  const [redirecting, setRedirecting] = useState(false);
  params.delete("auth_error");
  const query = params.toString();
  const returnTo = `${location.pathname}${query === "" ? "" : `?${query}`}`;
  const message = signInMessage(authError, unavailable);

  return (
    <AuthScreen
      icon={<InboxIcon />}
      title="Approvals"
      description="Review and decide the actions your agents are waiting on."
    >
      <Button
        className="w-full"
        loading={redirecting}
        onClick={() => {
          setRedirecting(true);
          window.location.assign(signInUrl(returnTo));
        }}
      >
        {redirecting ? "Redirecting…" : label}
      </Button>
      <ActionMessage tone="error">{message}</ActionMessage>
    </AuthScreen>
  );
}
