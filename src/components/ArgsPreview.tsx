/** Policy changes carry a line-by-line before/after in `policy_diff`. */
function policyDiff(value: unknown): string[] {
  const lines = (value as { policy_diff?: unknown } | null)?.policy_diff;
  return Array.isArray(lines) ? lines.map(String) : [];
}

function PolicyDiff({ lines }: { lines: string[] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Approval policy change</p>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
        {lines.map((line, i) => (
          <span
            key={`${i}:${line}`}
            className={
              line.startsWith("- ")
                ? "block text-destructive"
                : "block text-muted-foreground"
            }
          >
            {line}
          </span>
        ))}
      </pre>
    </div>
  );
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
      {diff.length > 0 && <PolicyDiff lines={diff} />}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{label}</p>
        <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap">
          {text}
        </pre>
      </div>
    </div>
  );
}
