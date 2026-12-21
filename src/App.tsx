import type { ApprovalList } from "@shcallaway/approvals-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellIcon,
  FingerprintIcon,
  InboxIcon,
  LogOutIcon,
  ChevronsUpDownIcon,
  ScrollTextIcon,
  ShieldQuestionIcon,
  ToggleRightIcon,
} from "lucide-react";
import { Fragment, useEffect } from "react";
import {
  Link,
  matchPath,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  api,
  setUnauthenticatedHandler,
  type SessionState,
  signOut,
  useSession,
} from "./lib/api";
import { AutoApprove } from "./pages/AutoApprove";
import { AlwaysAsk, AlwaysAskServer } from "./pages/AlwaysAsk";
import { BatchDetail } from "./pages/BatchDetail";
import { Inbox } from "./pages/Inbox";
import { Notifications } from "./pages/Notifications";
import { Passkeys } from "./pages/Passkeys";
import { Policies } from "./pages/Policies";
import { RequestDetail } from "./pages/RequestDetail";
import { SignIn } from "./pages/SignIn";

const NAV = [
  { to: "/", label: "Approvals", icon: InboxIcon },
  { to: "/auto-approve", label: "Approval mode", icon: ToggleRightIcon },
  { to: "/always-ask", label: "Always ask me", icon: ShieldQuestionIcon },
  { to: "/passkeys", label: "Passkeys", icon: FingerprintIcon },
  { to: "/policies", label: "Policies", icon: ScrollTextIcon },
  { to: "/notifications", label: "Notifications", icon: BellIcon },
];

export function usePending(enabled = true) {
  return useQuery({
    queryKey: ["requests", "pending"],
    queryFn: () => api<ApprovalList>("/requests?status=pending"),
    refetchInterval: 15_000,
    enabled,
  });
}

/** Child pages keep their section's item: a request or batch belongs to Approvals. */
function isActive(to: string, pathname: string) {
  return to === "/"
    ? pathname === "/" || /^\/(r|b)(\/|$)/.test(pathname)
    : matchPath({ path: to, end: false }, pathname) !== null;
}

function Crumbs({ pathname }: { pathname: string }) {
  const section = NAV.find((item) => isActive(item.to, pathname)) ?? NAV[0];
  if (!section) return null;
  const child = pathname.startsWith("/r/")
    ? "Request"
    : pathname.startsWith("/b/")
      ? "Batch"
      : pathname === "/policies/new"
        ? "New policy"
        : pathname !== section.to && pathname !== "/"
          ? decodeURIComponent(pathname.split("/").pop() ?? "")
          : null;
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {child ? (
          <Fragment>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={section.to}>{section.label}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage className="max-w-40 truncate">
                {child}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </Fragment>
        ) : (
          <BreadcrumbItem>
            <BreadcrumbPage>{section.label}</BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function AppSidebar({
  pathname,
  count,
  email,
}: {
  pathname: string;
  count: number;
  email: string;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/">
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <InboxIcon className="size-4" />
                </div>
                <span className="truncate font-semibold">Approvals</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.to, pathname)}
                    onClick={() => setOpenMobile(false)}
                  >
                    <Link to={item.to}>
                      <item.icon />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                  {item.to === "/" && count > 0 && (
                    <SidebarMenuBadge>{count}</SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg">
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg">
                      {email.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm">{email}</span>
                  <ChevronsUpDownIcon className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
                side={isMobile ? "bottom" : "right"}
                align="end"
              >
                <DropdownMenuItem onSelect={() => void signOut()}>
                  <LogOutIcon />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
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

  if (isPending)
    return (
      <div className="flex min-h-dvh flex-col gap-4 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full max-w-3xl" />
      </div>
    );
  if (!session)
    return <SignIn label={data?.signInLabel} unavailable={isError} />;

  return (
    <SidebarProvider>
      <AppSidebar
        pathname={pathname}
        count={count}
        email={session.user.email ?? session.user.name ?? "Signed in"}
      />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-[orientation=vertical]:h-4"
          />
          <Crumbs pathname={pathname} />
        </header>
        <div className="flex flex-1 flex-col gap-4 p-4 md:p-6">
          <div className="flex w-full max-w-4xl flex-col gap-4">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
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
