import { AppShell, type AppShellCrumb, LoadingState } from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { BellIcon, FingerprintIcon, InboxIcon, ServerIcon } from "lucide-react";
import { useEffect } from "react";
import {
  Link,
  matchPath,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
  Outlet,
} from "react-router-dom";

import {
  setUnauthenticatedHandler,
  type SessionState,
  signOut,
  useSession,
} from "./lib/api";
import { usePending } from "./lib/pending";
import { BatchDetail } from "./pages/BatchDetail";
import { Inbox } from "./pages/Inbox";
import { Mode } from "./pages/Mode";
import { Notifications } from "./pages/Notifications";
import { Passkeys } from "./pages/Passkeys";
import { RequestDetail } from "./pages/RequestDetail";
import { NewServerRule, ServerDetail, Servers } from "./pages/Servers";
import { SignIn } from "./pages/SignIn";

const NAV = [
  { to: "/", label: "Approvals", icon: <InboxIcon /> },
  { to: "/servers", label: "Servers", icon: <ServerIcon /> },
  { to: "/passkeys", label: "Passkeys", icon: <FingerprintIcon /> },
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
  if (pathname === "/servers/new") return "Add server rule";
  if (pathname === "/mode") return "Approval mode";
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

function ServerRedirect() {
  const { slug = "" } = useParams();
  return <Navigate to={`/servers/${encodeURIComponent(slug)}`} replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Inbox />} />
        <Route path="/r/:id" element={<RequestDetail />} />
        <Route path="/b/:id" element={<BatchDetail />} />
        <Route path="/servers" element={<Servers />} />
        <Route path="/servers/new" element={<NewServerRule />} />
        <Route path="/servers/:slug" element={<ServerDetail />} />
        <Route path="/mode" element={<Mode />} />
        <Route path="/passkeys" element={<Passkeys />} />
        <Route path="/notifications" element={<Notifications />} />
        {/* Old routes, from before Policies, Always ask me and Approval mode became Servers. */}
        <Route path="/policies" element={<Navigate to="/servers" replace />} />
        <Route
          path="/always-ask"
          element={<Navigate to="/servers" replace />}
        />
        <Route
          path="/policies/new"
          element={<Navigate to="/servers/new" replace />}
        />
        <Route path="/policies/:slug" element={<ServerRedirect />} />
        <Route path="/always-ask/:slug" element={<ServerRedirect />} />
        <Route path="/auto-approve" element={<Navigate to="/mode" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
