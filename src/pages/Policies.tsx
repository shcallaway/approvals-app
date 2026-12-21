import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router-dom";
import {
  EmptyCard,
  ErrorText,
  LoadingButton,
  PageHeader,
  PageStatus,
} from "@/components/page";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Textarea } from "@/components/ui/textarea";
import type { ApprovalPolicy, PolicyList } from "../gen/api";
import { isUserCancel } from "../lib/action";
import { api, errorMessage } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TEMPLATE = JSON.stringify(
  { default: "writes", tools: {}, strength: "any" },
  null,
  2,
);

const DEFAULT: Record<ApprovalPolicy["default"] & string, string> = {
  none: "Nothing gated by default",
  writes: "Writes gated by default",
  all: "Every call gated by default",
};

function summary(p: ApprovalPolicy): string {
  const rules = Object.keys(p.tools ?? {}).length;
  const base = DEFAULT[p.default ?? "none"] ?? `Default ${p.default}`;
  return rules ? `${base} · ${plural(rules, "tool rule")}` : base;
}

const FORMAT: Array<[string, string]> = [
  [
    "default",
    "none, writes or all: what gates a tool with no rule of its own.",
  ],
  [
    "tools",
    'Rules by tool name or glob: "never", "always", "writes", or { "when": … }. An exact name beats a glob, a glob beats the default.',
  ],
  [
    "when",
    '{ "arg", "equals" | "matches" | "in" | "not_in" }, "new_recipient", { "new_recipient": { "keys": […] } }, { "any": [conditions] } (at least one holds; no new_recipient), or { "all": [conditions] } (members may be an any; at most one new_recipient). not_in holds when the argument is missing or off the list.',
  ],
  ["strength", "any, or strong to require a passkey on the web."],
  [
    "methods",
    'Discord buttons work on any-strength requests unless it lists "no-discord".',
  ],
];

function PolicyFormat() {
  return (
    <div
      id="policy-format"
      className="flex flex-col gap-2 text-sm text-muted-foreground"
    >
      <p className="font-medium text-foreground">Policy format</p>
      {FORMAT.map(([k, v]) => (
        <p key={k}>
          <code className="font-mono text-foreground">{k}</code> {v}
        </p>
      ))}
    </div>
  );
}

function Editor({ slug, initial }: { slug: string | null; initial: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const original = initial;
  const [name, setName] = useState("");
  const [text, setText] = useState(original);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => setText(original), [original]);
  const target = slug ?? name.trim();

  async function submit(body: ApprovalPolicy | null) {
    setError(null);
    setSaving(true);
    try {
      const assertion = await stepUp("policy");
      await api(`/policies/${encodeURIComponent(target)}`, {
        method: "POST",
        body: { policy: body, assertion },
      });
      await queryClient.invalidateQueries({ queryKey: ["policies"] });
      navigate("/policies");
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      setRemoving(false);
    } finally {
      setSaving(false);
    }
  }

  function save() {
    if (!SLUG.test(target)) {
      setError("Server slug: lowercase letters, digits and dashes.");
      return;
    }
    let parsed: ApprovalPolicy;
    try {
      parsed = JSON.parse(text) as ApprovalPolicy;
    } catch {
      setError("Not valid JSON.");
      return;
    }
    void submit(parsed);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{slug === null ? "New policy" : slug}</CardTitle>
        <CardDescription>
          Calls to a server are gated by its policy.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {slug === null && (
          <Field className="sm:max-w-xs">
            <FieldLabel htmlFor="policy-slug">Server slug</FieldLabel>
            <Input
              id="policy-slug"
              value={name}
              maxLength={64}
              placeholder="obsidian"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
        )}
        <PolicyFormat />
        <Field>
          <FieldLabel htmlFor="policy-json">Policy JSON</FieldLabel>
          <Textarea
            id="policy-json"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            rows={Math.min(28, Math.max(8, text.split("\n").length + 1))}
            className="font-mono text-xs"
            aria-describedby="policy-format"
          />
        </Field>
        <ErrorText>{error}</ErrorText>
      </CardContent>
      <CardFooter className="flex flex-wrap items-center gap-2">
        <LoadingButton
          onClick={save}
          loading={saving && !removing}
          disabled={slug !== null && text === original}
        >
          {slug === null ? "Add policy" : "Save"}
        </LoadingButton>
        <Button asChild variant="ghost">
          <Link to="/policies">Cancel</Link>
        </Button>
        {slug !== null && (
          <Button
            variant="destructive"
            className="ml-auto"
            disabled={saving}
            onClick={() => setRemoving(true)}
          >
            Remove policy
          </Button>
        )}
      </CardFooter>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the {slug} policy?</AlertDialogTitle>
            <AlertDialogDescription>
              Calls to this server stop being gated. You'll confirm with a
              passkey first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving && removing}
              onClick={(e) => {
                e.preventDefault();
                void submit(null);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export function Policies() {
  const { slug } = useParams();
  const isNew = useMatch("/policies/new") !== null;
  const q = useQuery({
    queryKey: ["policies"],
    queryFn: () => api<PolicyList>("/policies"),
  });
  if (q.isPending || q.isError)
    return (
      <>
        <PageHeader title="Policies" />
        <PageStatus
          loading={q.isPending}
          error="Policies couldn’t be loaded."
          onRetry={() => void q.refetch()}
        />
      </>
    );
  const policies = [...q.data.policies].sort((a, b) =>
    a.slug.localeCompare(b.slug),
  );
  const current = slug ? policies.find((p) => p.slug === slug) : undefined;

  if (isNew)
    return (
      <>
        <PageHeader title="New policy" />
        <Editor slug={null} initial={TEMPLATE} />
      </>
    );

  if (slug)
    return (
      <>
        <PageHeader title={slug} />
        {current ? (
          <Editor
            slug={slug}
            initial={JSON.stringify(current.policy, null, 2)}
          />
        ) : (
          <EmptyCard title={`No policy for ${slug}.`} />
        )}
      </>
    );

  return (
    <>
      <PageHeader
        title="Policies"
        actions={
          <Button asChild>
            <Link to="/policies/new">New policy</Link>
          </Button>
        }
      />
      {policies.length === 0 ? (
        <EmptyCard title="No policies" />
      ) : (
        <ItemGroup className="gap-2">
          {policies.map(({ slug: s, policy }) => (
            <Item key={s} variant="outline" asChild>
              <Link to={`/policies/${encodeURIComponent(s)}`}>
                <ItemContent>
                  <ItemTitle>
                    {s}
                    {policy.strength === "strong" && (
                      <Badge variant="outline">Passkey</Badge>
                    )}
                  </ItemTitle>
                  <ItemDescription>{summary(policy)}</ItemDescription>
                </ItemContent>
              </Link>
            </Item>
          ))}
        </ItemGroup>
      )}
    </>
  );
}
