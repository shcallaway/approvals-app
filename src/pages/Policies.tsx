import {
  ActionMessage,
  Button,
  Checkbox,
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
  EmptyState,
  Facts,
  Field,
  FormActions,
  FormPage,
  Input,
  isUserCancel,
  Label,
  ListPage,
  Page,
  Select,
  Textarea,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router-dom";
import type { z } from "zod";

import { ApprovalPolicySchema, PolicyListSchema } from "../gen/schemas.gen";
import { api, errorMessage, send } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

type ApprovalPolicy = z.output<typeof ApprovalPolicySchema>;
type ToolRule = ApprovalPolicy["tools"][string];

const NEW_POLICY: ApprovalPolicy = ApprovalPolicySchema.parse({
  default: "writes",
});

const DEFAULTS: Record<ApprovalPolicy["default"], string> = {
  none: "Nothing",
  writes: "Writes",
  all: "Everything",
};

const SIMPLE_RULES: Record<"never" | "always" | "writes", string> = {
  never: "Never asks",
  always: "Always asks",
  writes: "Asks for writes",
};

const ASKS: Record<ApprovalPolicy["default"], string> = {
  none: "Never asks",
  writes: "Asks for writes",
  all: "Asks for everything",
};

/** "Asks for writes", "Asks for everything with a passkey". */
function describe(p: ApprovalPolicy): string {
  const base = ASKS[p.default];
  if (p.strength !== "strong" || p.default === "none") return base;
  return `${base} with a passkey`;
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

interface RuleRow {
  key: number;
  tool: string;
  rule: ToolRule;
}

interface FormState {
  policy: ApprovalPolicy;
  rows: RuleRow[];
}

let nextKey = 0;

function toState(policy: ApprovalPolicy): FormState {
  return {
    policy,
    rows: Object.entries(policy.tools).map(([tool, rule]) => ({
      key: nextKey++,
      tool,
      rule,
    })),
  };
}

function toPolicy({ policy, rows }: FormState): ApprovalPolicy {
  return {
    ...policy,
    tools: Object.fromEntries(
      rows
        .filter((r) => r.tool.trim() !== "")
        .map((r) => [r.tool.trim(), r.rule]),
    ),
  };
}

function ruleValue(rule: ToolRule): string {
  return typeof rule === "string" ? rule : "custom";
}

function PolicyRules({
  rows,
  onChange,
}: {
  rows: RuleRow[];
  onChange: (rows: RuleRow[]) => void;
}) {
  const update = (key: number, patch: Partial<RuleRow>) => {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  return (
    <Field
      label="Tool rules"
      hint="A rule for one tool, or a pattern like create_*, beats the setting above."
    >
      <div className="grid gap-2">
        {rows.map((row) => (
          <div
            key={row.key}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,11rem)_auto] items-center gap-2"
          >
            <Input
              aria-label="Tool name"
              value={row.tool}
              placeholder="tool_name or pattern_*"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                update(row.key, { tool: e.target.value });
              }}
            />
            <Select
              aria-label={`Rule for ${row.tool === "" ? "this tool" : row.tool}`}
              value={ruleValue(row.rule)}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "never" || v === "always" || v === "writes")
                  update(row.key, { rule: v });
              }}
            >
              {(["never", "always", "writes"] as const).map((v) => (
                <option key={v} value={v}>
                  {SIMPLE_RULES[v]}
                </option>
              ))}
              {typeof row.rule === "string" ? null : (
                <option value="custom">Custom condition</option>
              )}
            </Select>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onChange(rows.filter((r) => r.key !== row.key));
              }}
            >
              Remove
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onChange([...rows, { key: nextKey++, tool: "", rule: "always" }]);
            }}
          >
            Add rule
          </Button>
        </div>
      </div>
    </Field>
  );
}

function Editor({
  slug,
  initial,
}: {
  slug: string | null;
  initial: ApprovalPolicy;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [state, setState] = useState<FormState>(() => toState(initial));
  // What the JSON box shows while it is being typed in; null follows the form.
  const [draft, setDraft] = useState<{ text: string; valid: boolean } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const target = slug ?? name.trim();
  const policy = toPolicy(state);
  const methods = policy.methods;
  const discord = !methods.includes("no-discord");

  function setPolicy(patch: Partial<ApprovalPolicy>) {
    setDraft(null);
    setState((s) => ({ ...s, policy: { ...s.policy, ...patch } }));
  }

  async function submit(body: ApprovalPolicy | null) {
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
    } finally {
      setSaving(false);
    }
  }

  function save() {
    if (!SLUG.test(target)) {
      setError("Server slug: lowercase letters, digits and dashes.");
      return;
    }
    if (draft !== null && !draft.valid) {
      setError("The JSON isn't a valid policy yet. Fix it or close the JSON.");
      return;
    }
    const names = state.rows.map((r) => r.tool.trim()).filter((t) => t !== "");
    if (new Set(names).size !== names.length) {
      setError("Each tool can have only one rule.");
      return;
    }
    if (slug !== null && JSON.stringify(policy) === JSON.stringify(initial)) {
      void navigate("/policies");
      return;
    }
    void submit(policy);
  }

  const jsonText = draft?.text ?? JSON.stringify(policy, null, 2);

  return (
    <FormPage
      title={slug ?? "New policy"}
      {...(slug === null ? {} : { description: describe(policy) })}
      menuLabel="this policy"
      {...(slug === null
        ? {}
        : {
            menu: [
              {
                label: "Remove policy",
                onSelect: () => void submit(null),
                confirm: {
                  title: `Remove the ${slug} policy?`,
                  description:
                    "Calls to this server stop being gated. You'll confirm with a passkey first.",
                  confirmLabel: "Remove",
                },
              },
            ],
          })}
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
      <Field
        label="Asks for approval on"
        hint="Applies to tools with no rule of their own."
      >
        <Select
          value={policy.default}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "none" || v === "writes" || v === "all")
              setPolicy({ default: v });
          }}
        >
          {(["none", "writes", "all"] as const).map((v) => (
            <option key={v} value={v}>
              {DEFAULTS[v]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Approve with">
        <Select
          value={policy.strength}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "any" || v === "strong") setPolicy({ strength: v });
          }}
        >
          <option value="any">Any method</option>
          <option value="strong">A passkey</option>
        </Select>
      </Field>
      {policy.strength === "any" && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="policy-discord"
            checked={discord}
            onCheckedChange={(on) => {
              setPolicy({
                methods:
                  on === true
                    ? methods.filter((m) => m !== "no-discord")
                    : [...methods, "no-discord"],
              });
            }}
          />
          <Label htmlFor="policy-discord">Allow approving from Discord</Label>
        </div>
      )}
      <PolicyRules
        rows={state.rows}
        onChange={(rows) => {
          setDraft(null);
          setState((s) => ({ ...s, rows }));
        }}
      />
      <Disclosure>
        <DisclosureTrigger>Edit as JSON</DisclosureTrigger>
        <DisclosureContent>
          <Field label="Policy JSON">
            <Textarea
              value={jsonText}
              onChange={(e) => {
                const text = e.target.value;
                try {
                  const parsed = ApprovalPolicySchema.safeParse(
                    JSON.parse(text),
                  );
                  if (parsed.success) {
                    setDraft({ text, valid: true });
                    setState(toState(parsed.data));
                    return;
                  }
                } catch {
                  // Not JSON yet: keep the text and flag it on save.
                }
                setDraft({ text, valid: false });
              }}
              spellCheck={false}
              rows={Math.min(24, Math.max(8, jsonText.split("\n").length + 1))}
            />
          </Field>
          <Facts items={FORMAT.map(([k, v]) => ({ label: k, value: v }))} />
        </DisclosureContent>
      </Disclosure>
      <ActionMessage tone="error">{error}</ActionMessage>
      <FormActions
        submitLabel={slug === null ? "Add policy" : "Save"}
        submitting={saving}
        onSubmit={save}
        onCancel={() => {
          void navigate("/policies");
        }}
      />
    </FormPage>
  );
}

function listStatus(
  total: number,
  shown: number,
): "empty" | "no-results" | "ready" {
  if (total === 0) return "empty";
  return shown === 0 ? "no-results" : "ready";
}

function Policies404({ slug }: { slug: string }) {
  return (
    <Page title={slug}>
      <EmptyState title={`No policy for ${slug}.`} />
    </Page>
  );
}

export function Policies() {
  const { slug: routeSlug } = useParams();
  const slug = routeSlug ?? "";
  const isNew = useMatch("/policies/new") !== null;
  const [query, setQuery] = useState("");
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

  if (isNew) return <Editor slug={null} initial={NEW_POLICY} />;

  if (slug !== "")
    return current === undefined ? (
      <Policies404 slug={slug} />
    ) : (
      <Editor slug={slug} initial={current.policy} />
    );

  const term = query.trim().toLowerCase();
  const shown =
    term === "" ? policies : policies.filter((p) => p.slug.includes(term));
  return (
    <ListPage
      title="Policies"
      action={
        <Button asChild>
          <Link to="/policies/new">New policy</Link>
        </Button>
      }
      {...(policies.length > 0
        ? {
            search: {
              value: query,
              onChange: setQuery,
              placeholder: "Search policies",
            },
          }
        : {})}
      status={listStatus(policies.length, shown.length)}
      empty={{ title: "No policies" }}
      onClearFilters={() => {
        setQuery("");
      }}
      linkAs={Link}
      aria-label="Policies"
      items={shown.map(({ slug: s, policy }) => {
        const rules = Object.keys(policy.tools).length;
        return {
          id: s,
          title: s,
          description: describe(policy),
          ...(rules > 0 ? { meta: [plural(rules, "tool rule")] } : {}),
          to: `/policies/${encodeURIComponent(s)}`,
        };
      })}
    />
  );
}
