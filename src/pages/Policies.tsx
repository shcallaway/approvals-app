import {
  ActionBar,
  ActionMessage,
  Badge,
  Button,
  Code,
  ConfirmDialog,
  DataList,
  DataListItem,
  EmptyState,
  Field,
  FormPage,
  isUserCancel,
  ListPage,
  ListRow,
  ListRowContent,
  ListRowDescription,
  ListRowTitle,
  Page,
  Textarea,
  Input,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router-dom";
import type { z } from "zod";

import type { ApprovalPolicySchema } from "../gen/schemas.gen";
import { PolicyListSchema } from "../gen/schemas.gen";
import { api, errorMessage, send } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TEMPLATE = JSON.stringify(
  { default: "writes", tools: {}, strength: "any" },
  null,
  2,
);

type ApprovalPolicy = z.output<typeof ApprovalPolicySchema>;

const DEFAULT: Record<ApprovalPolicy["default"], string> = {
  none: "Nothing gated by default",
  writes: "Writes gated by default",
  all: "Every call gated by default",
};

function summary(p: ApprovalPolicy): string {
  const rules = Object.keys(p.tools).length;
  const base = DEFAULT[p.default];
  return rules > 0 ? `${base} · ${plural(rules, "tool rule")}` : base;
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
          <Code>{k}</Code> {v}
        </p>
      ))}
    </div>
  );
}

function Editor({ slug, initial }: { slug: string | null; initial: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [text, setText] = useState(initial);
  // Follow a new `initial` (the policy was reloaded) while keeping other state.
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setText(initial);
  }
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const target = slug ?? name.trim();

  async function submit(body: unknown) {
    setError(null);
    setSaving(true);
    try {
      const assertion = await stepUp("policy");
      await send(`/policies/${encodeURIComponent(target)}`, {
        method: "POST",
        body: { policy: body, assertion },
      });
      await queryClient.invalidateQueries({ queryKey: ["policies"] });
      await navigate("/policies");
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
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("Not valid JSON.");
      return;
    }
    void submit(parsed);
  }

  return (
    <FormPage
      title={slug ?? "New policy"}
      description="Calls to a server are gated by its policy."
    >
      {slug === null && (
        <Field label="Server slug">
          <Input
            value={name}
            maxLength={64}
            placeholder="obsidian"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </Field>
      )}
      <PolicyFormat />
      <Field label="Policy JSON">
        <Textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          spellCheck={false}
          rows={Math.min(28, Math.max(8, text.split("\n").length + 1))}
          className="font-mono text-xs"
          aria-describedby="policy-format"
        />
      </Field>
      <ActionMessage tone="error">{error}</ActionMessage>
      <ActionBar>
        <Button asChild variant="ghost">
          <Link to="/policies">Cancel</Link>
        </Button>
        {slug !== null && (
          <Button
            variant="destructive"
            disabled={saving}
            onClick={() => {
              setRemoving(true);
            }}
          >
            Remove policy
          </Button>
        )}
        <Button
          onClick={save}
          loading={saving && !removing}
          disabled={slug !== null && text === initial}
        >
          {slug === null ? "Add policy" : "Save"}
        </Button>
      </ActionBar>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove the ${slug} policy?`}
        description="Calls to this server stop being gated. You'll confirm with a passkey first."
        confirmLabel="Remove"
        destructive
        loading={saving && removing}
        onConfirm={() => void submit(null)}
      />
    </FormPage>
  );
}

export function Policies() {
  const { slug: routeSlug } = useParams();
  const slug = routeSlug ?? "";
  const isNew = useMatch("/policies/new") !== null;
  const q = useQuery({
    queryKey: ["policies"],
    queryFn: () => api("/policies", PolicyListSchema),
  });
  if (q.isPending || q.isError)
    return (
      <Page
        title="Policies"
        status={q.isPending ? "loading" : "error"}
        error="Policies couldn’t be loaded."
        onRetry={() => void q.refetch()}
      />
    );
  const policies = q.data.policies.toSorted((a, b) =>
    a.slug.localeCompare(b.slug),
  );
  const current =
    slug === "" ? undefined : policies.find((p) => p.slug === slug);

  if (isNew) return <Editor slug={null} initial={TEMPLATE} />;

  if (slug !== "")
    return current === undefined ? (
      <Page title={slug}>
        <EmptyState title={`No policy for ${slug}.`} />
      </Page>
    ) : (
      <Editor slug={slug} initial={JSON.stringify(current.policy, null, 2)} />
    );

  return (
    <ListPage
      title="Policies"
      actions={
        <Button asChild>
          <Link to="/policies/new">New policy</Link>
        </Button>
      }
      status={policies.length === 0 ? "empty" : "ready"}
      emptyState={<EmptyState title="No policies" />}
    >
      <DataList>
        {policies.map(({ slug: s, policy }) => (
          <DataListItem key={s}>
            <ListRow asChild>
              <Link to={`/policies/${encodeURIComponent(s)}`}>
                <ListRowContent>
                  <ListRowTitle>
                    {s}
                    {policy.strength === "strong" && (
                      <Badge variant="outline">Passkey</Badge>
                    )}
                  </ListRowTitle>
                  <ListRowDescription>{summary(policy)}</ListRowDescription>
                </ListRowContent>
              </Link>
            </ListRow>
          </DataListItem>
        ))}
      </DataList>
    </ListPage>
  );
}
