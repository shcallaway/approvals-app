import { AppShell, type AppShellCrumb, LoadingState } from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import {
  BellIcon,
  FingerprintIcon,
  InboxIcon,
  ScrollTextIcon,
  ShieldQuestionIcon,
  ToggleRightIcon,
} from "lucide-react";
import { useEffect } from "react";
import {
  Link,
  matchPath,
  Navigate,
  Route,
  Routes,
  useLocation,
  Outlet,
} from "react-router-dom";

import {
  setUnauthenticatedHandler,
  type SessionState,
  signOut,
  useSession,
} from "./lib/api";
import { usePending } from "./lib/pending";
import { AlwaysAsk, AlwaysAskServer } from "./pages/AlwaysAsk";
import { AutoApprove } from "./pages/AutoApprove";
import { BatchDetail } from "./pages/BatchDetail";
import { Inbox } from "./pages/Inbox";
import { Notifications } from "./pages/Notifications";
import { Passkeys } from "./pages/Passkeys";
import { Policies } from "./pages/Policies";
import { RequestDetail } from "./pages/RequestDetail";
import { SignIn } from "./pages/SignIn";

const NAV = [
  { to: "/", label: "Approvals", icon: <InboxIcon /> },
  { to: "/auto-approve", label: "Approval mode", icon: <ToggleRightIcon /> },
  { to: "/always-ask", label: "Always ask me", icon: <ShieldQuestionIcon /> },
  { to: "/passkeys", label: "Passkeys", icon: <FingerprintIcon /> },
  { to: "/policies", label: "Policies", icon: <ScrollTextIcon /> },
  { to: "/notifications", label: "Notifications", icon: <BellIcon /> },
];

/** Child pages keep their section's item: a request or batch belongs to Approvals. */
function isActive(to: string, pathname: string) {
  return to === "/"
    ? pathname === "/" || /^\/(r|b)(\/|$)/.test(pathname)
    : matchPath({ path: to, end: false }, pathname) !== null;
}

function childCrumb(pathname: string, sectionTo: string): string | null {
  if (pathname.startsWith("/r/")) return "Request";
  if (pathname.startsWith("/b/")) return "Batch";
  if (pathname === "/policies/new") return "New policy";
  if (pathname !== sectionTo && pathname !== "/")
    return decodeURIComponent(pathname.split("/").pop() ?? "");
  return null;
}

/** The header trail: the section, then the child page when there is one. */
function breadcrumbFor(pathname: string): AppShellCrumb[] {
  const section = NAV.find((item) => isActive(item.to, pathname)) ?? NAV[0];
  if (!section) return [];
  const child = childCrumb(pathname, section.to);
  return child !== null
    ? [{ label: section.label, to: section.to }, { label: child }]
    : [{ label: section.label }];
}

function Shell() {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const { data, isPending, isError } = useSession();
  const session = data?.session;
  const { data: pending } = usePending(Boolean(session));
  const count =
    (pending?.requests.length ?? 0) + (pending?.batches.length ?? 0);

  useEffect(() => {
    setUnauthenticatedHandler(() =>
      queryClient.setQueryData<SessionState>(["session"], (previous) => ({
        session: null,
        signInLabel: previous?.signInLabel,
      })),
    );
  }, [queryClient]);

  useEffect(() => {
    document.title = count > 0 ? `(${count}) Approvals` : "Approvals";
  }, [count]);

  if (isPending) return <LoadingState />;
  if (!session)
    return <SignIn label={data?.signInLabel} unavailable={isError} />;

  const nav = [
    {
      items: NAV.map((item) => ({
        ...item,
        active: isActive(item.to, pathname),
        ...(item.to === "/" ? { attention: count } : {}),
      })),
    },
  ];

  return (
    <AppShell
      brand={{ name: "Approvals", icon: <InboxIcon />, to: "/" }}
      nav={nav}
      user={{
        ...(typeof session.user.name === "string" &&
        session.user.name !== "" &&
        session.user.name !== session.user.email
          ? { name: session.user.name }
          : {}),
        email: session.user.email ?? session.user.name ?? "Signed in",
        onSignOut: () => void signOut(),
      }}
      breadcrumb={breadcrumbFor(pathname)}
      linkAs={Link}
    >
      <Outlet />
    </AppShell>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Inbox />} />
        <Route path="/r/:id" element={<RequestDetail />} />
        <Route path="/b/:id" element={<BatchDetail />} />
        <Route path="/auto-approve" element={<AutoApprove />} />
        <Route path="/always-ask" element={<AlwaysAsk />} />
        <Route path="/always-ask/:slug" element={<AlwaysAskServer />} />
        <Route path="/passkeys" element={<Passkeys />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/policies" element={<Policies />} />
        <Route path="/policies/new" element={<Policies />} />
        <Route path="/policies/:slug" element={<Policies />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
