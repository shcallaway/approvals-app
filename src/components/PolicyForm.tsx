import {
  ActionMessage,
  Button,
  Checkbox,
  ControlGroup,
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
  Facts,
  Field,
  FormActions,
  Inline,
  Input,
  isUserCancel,
  OverflowMenu,
  Select,
  Stack,
  Textarea,
} from "@shcallaway/gui";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { z } from "zod";

import { ApprovalPolicySchema } from "../gen/schemas.gen";
import { errorMessage, send } from "../lib/api";
import { stepUp } from "../lib/passkey";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type ApprovalPolicy = z.output<typeof ApprovalPolicySchema>;
type ToolRule = ApprovalPolicy["tools"][string];

export const NEW_POLICY: ApprovalPolicy = ApprovalPolicySchema.parse({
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

export const ASKS: Record<ApprovalPolicy["default"], string> = {
  none: "Never asks",
  writes: "Asks for writes",
  all: "Asks for everything",
};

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
      <Stack gap="sm">
        {rows.map((row) => (
          <ControlGroup key={row.key}>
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
            <Inline align="center">
              <Stack>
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
              </Stack>
              <OverflowMenu
                label={row.tool === "" ? "this rule" : row.tool}
                items={[
                  {
                    label: "Remove rule",
                    onSelect: () => {
                      onChange(rows.filter((r) => r.key !== row.key));
                    },
                    confirm: {
                      title: "Remove this rule?",
                      description: "It takes effect when you save the policy.",
                      confirmLabel: "Remove",
                    },
                  },
                ]}
              />
            </Inline>
          </ControlGroup>
        ))}
        <Inline>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onChange([...rows, { key: nextKey++, tool: "", rule: "always" }]);
            }}
          >
            Add rule
          </Button>
        </Inline>
      </Stack>
    </Field>
  );
}

/** Saves (or, with null, removes) one server's policy after a passkey prompt. */
export async function writePolicy(
  queryClient: QueryClient,
  slug: string,
  body: ApprovalPolicy | null,
) {
  const assertion = await stepUp("policy");
  await send(`/policies/${encodeURIComponent(slug)}`, {
    method: "POST",
    body: { policy: body, assertion },
  });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["policies"] }),
    queryClient.invalidateQueries({ queryKey: ["pins"] }),
  ]);
}

/** The policy as the form edits it: tool pins are edited in the Tools section. */
function withoutPins(policy: ApprovalPolicy) {
  return Object.fromEntries(
    Object.entries(policy).filter(([key]) => key !== "pinned"),
  );
}

const NO_CHOICES: string[] = [];

/** The one policy form for a server: what is gated, how it is approved, tool rules. */
export function PolicyForm({
  slug,
  exists,
  initial,
  choices = NO_CHOICES,
}: {
  /** The server; null on the add page, which asks which server. */
  slug: string | null;
  /** On the add page: the servers that have no policy yet. */
  choices?: string[];
  /** Whether the server already has a saved policy. */
  exists: boolean;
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
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const target = slug ?? name.trim();
  // Always-ask tools are the policy's `pinned` list. The Tools section edits it,
  // so a save here keeps whatever is pinned now.
  const policy: ApprovalPolicy = {
    ...toPolicy(state),
    pinned: initial.pinned,
  };
  const methods = policy.methods;
  const discord = !methods.includes("no-discord");

  function setPolicy(patch: Partial<ApprovalPolicy>) {
    setDraft(null);
    setState((s) => ({ ...s, policy: { ...s.policy, ...patch } }));
  }

  async function submit() {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await writePolicy(queryClient, target, policy);
      if (slug === null)
        await navigate(`/servers/${encodeURIComponent(target)}`);
      else setNotice("Saved.");
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function save() {
    setNotice(null);
    if (!SLUG.test(target)) {
      setError("Choose a server.");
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
    if (exists && JSON.stringify(policy) === JSON.stringify(initial)) {
      setNotice("Nothing to save.");
      return;
    }
    void submit();
  }

  const jsonText = draft?.text ?? JSON.stringify(withoutPins(policy), null, 2);

  return (
    <>
      {slug === null && (
        <Field label="Server">
          <Select
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          >
            <option value="">Choose a server</option>
            {choices.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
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
        <Field label="Allow approving from Discord">
          <Checkbox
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
        </Field>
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
      <ActionMessage tone="notice">{notice}</ActionMessage>
      <FormActions
        submitLabel={slug === null ? "Add server rule" : "Save"}
        submitting={saving}
        onSubmit={save}
        {...(slug === null
          ? {
              onCancel: () => {
                void navigate("/servers");
              },
            }
          : {})}
      />
    </>
  );
}
