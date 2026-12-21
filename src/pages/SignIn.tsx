import { useState } from "react";
import { useLocation } from "react-router-dom";
import { LoadingButton } from "@/components/page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { signInUrl } from "../lib/api";

const ERRORS: Record<string, string> = {
  denied: "This account isn't allowed to use Approvals.",
  state: "The sign-in link expired. Try again.",
  exchange: "Sign-in failed. Try again.",
  provider: "Sign-in failed. Try again.",
};

/** shadcn login-01 block: a centered card with one button. */
export function SignIn({
  label = "Continue with SSO",
  unavailable = false,
}: {
  label?: string;
  unavailable?: boolean;
}) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const authError = params.get("auth_error");
  const [redirecting, setRedirecting] = useState(false);
  params.delete("auth_error");
  const query = params.toString();
  const returnTo = `${location.pathname}${query ? `?${query}` : ""}`;
  const message = authError
    ? (ERRORS[authError] ?? ERRORS.provider)
    : unavailable
      ? "Approvals is unreachable right now."
      : null;

  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Approvals</CardTitle>
            <CardDescription>
              Review and decide the actions your agents are waiting on.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <LoadingButton
              className="w-full"
              loading={redirecting}
              onClick={() => {
                setRedirecting(true);
                window.location.assign(signInUrl(returnTo));
              }}
            >
              {redirecting ? "Redirecting…" : label}
            </LoadingButton>
            {message && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
