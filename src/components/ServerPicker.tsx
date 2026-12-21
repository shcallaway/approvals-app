import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { Label } from "@/components/ui/label";

/** How many recently used servers are lifted to the top. */
const RECENT_LIMIT = 6;

/** Searchable server checklist: recently used first, the rest A to Z. */
export function ServerPicker({
  servers,
  recent,
  picked,
  onChange,
}: {
  servers: string[];
  /** Slugs by last use, newest first; unknown slugs are ignored. */
  recent: string[];
  picked: ReadonlySet<string>;
  onChange(next: Set<string>): void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sorted = [...servers].sort((a, b) => a.localeCompare(b));
  const visible = q
    ? sorted.filter((s) => s.toLowerCase().includes(q))
    : sorted;
  const top = q
    ? []
    : recent.filter((s) => servers.includes(s)).slice(0, RECENT_LIMIT);
  const rest = visible.filter((s) => !top.includes(s));

  const setMany = (slugs: string[], on: boolean) => {
    const next = new Set(picked);
    for (const s of slugs) {
      if (on) next.add(s);
      else next.delete(s);
    }
    onChange(next);
  };

  const row = (slug: string) => (
    <Item key={slug} variant="outline" size="sm" asChild>
      <Label>
        <Checkbox
          checked={picked.has(slug)}
          onCheckedChange={(v) => setMany([slug], v === true)}
        />
        <ItemContent>
          <ItemTitle className="break-all">{slug}</ItemTitle>
        </ItemContent>
      </Label>
    </Item>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search servers"
          aria-label="Search servers"
        />
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground tabular-nums">
          {picked.size} selected
        </span>
        <span className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMany(visible, true)}
            disabled={visible.length === 0}
          >
            Select all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMany(visible, false)}
            disabled={visible.length === 0}
          >
            Select none
          </Button>
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No server matches “{query.trim()}”.
        </p>
      ) : (
        <>
          {top.length > 0 && (
            <>
              <p className="text-sm font-medium">Recently used</p>
              <ItemGroup className="gap-2">{top.map(row)}</ItemGroup>
            </>
          )}
          {top.length > 0 && rest.length > 0 && (
            <p className="text-sm font-medium">Other servers</p>
          )}
          {rest.length > 0 && (
            <ItemGroup className="gap-2">{rest.map(row)}</ItemGroup>
          )}
        </>
      )}
    </div>
  );
}
