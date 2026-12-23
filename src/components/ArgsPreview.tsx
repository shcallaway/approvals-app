import {
  CodeBlock,
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
  Stack,
} from "@shcallaway/gui";
import { z } from "zod";

/** Policy changes carry a line-by-line before/after in `policy_diff`. */
const policyDiffSchema = z.object({ policy_diff: z.array(z.unknown()) });

function policyDiff(value: unknown): string[] {
  const parsed = policyDiffSchema.safeParse(value);
  return parsed.success ? parsed.data.policy_diff.map(String) : [];
}

/** One line of the arguments: the keys, or the text cut short. */
function summary(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const keys = Object.keys(value);
    return keys.length === 0 ? "none" : keys.join(", ");
  }
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

/** The gateway's redacted args preview (secrets already masked server-side). */
export function ArgsPreview({
  value,
  label = "Arguments",
}: {
  value: unknown;
  label?: string;
}) {
  if (value === null || value === undefined) return null;
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const diff = policyDiff(value);
  return (
    <Stack gap="sm">
      {diff.length > 0 && (
        <CodeBlock label="Approval policy change" value={diff.join("\n")} />
      )}
      <Disclosure>
        <DisclosureTrigger>
          {label} · {summary(value)}
        </DisclosureTrigger>
        <DisclosureContent>
          <CodeBlock label={label} value={text} />
        </DisclosureContent>
      </Disclosure>
    </Stack>
  );
}
