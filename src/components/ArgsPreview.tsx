import { CodeBlock } from "@shcallaway/gui";
import { z } from "zod";

/** Policy changes carry a line-by-line before/after in `policy_diff`. */
const policyDiffSchema = z.object({ policy_diff: z.array(z.unknown()) });

function policyDiff(value: unknown): string[] {
  const parsed = policyDiffSchema.safeParse(value);
  return parsed.success ? parsed.data.policy_diff.map(String) : [];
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
    <div className="flex flex-col gap-3">
      {diff.length > 0 && (
        <CodeBlock
          label="Approval policy change"
          value={diff.join("\n")}
          wrap
        />
      )}
      <CodeBlock label={label} value={text} wrap />
    </div>
  );
}
