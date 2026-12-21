import { CodeBlock } from "@shcallaway/gui";

/** Policy changes carry a line-by-line before/after in `policy_diff`. */
function policyDiff(value: unknown): string[] {
  const lines = (value as { policy_diff?: unknown } | null)?.policy_diff;
  return Array.isArray(lines) ? lines.map(String) : [];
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
