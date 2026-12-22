import {
  Button,
  Checkbox,
  DataList,
  DataListItem,
  FilterBar,
  Label,
  ListRow,
  ListRowContent,
  ListRowTitle,
  SectionLabel,
} from "@shcallaway/gui";
import { useState } from "react";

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
  onChange: (next: Set<string>) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sorted = servers.toSorted((a, b) => a.localeCompare(b));
  const visible =
    q === "" ? sorted : sorted.filter((s) => s.toLowerCase().includes(q));
  const top =
    q !== ""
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
    <DataListItem key={slug}>
      <ListRow asChild>
        <Label>
          <Checkbox
            checked={picked.has(slug)}
            onCheckedChange={(v) => {
              setMany([slug], v === true);
            }}
          />
          <ListRowContent>
            <ListRowTitle className="break-all">{slug}</ListRowTitle>
          </ListRowContent>
        </Label>
      </ListRow>
    </DataListItem>
  );

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        search={{
          value: query,
          onChange: (e) => {
            setQuery(e.target.value);
          },
          placeholder: "Search servers",
          "aria-label": "Search servers",
        }}
      />
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground tabular-nums">
          {picked.size} selected
        </span>
        <span className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMany(visible, true);
            }}
            disabled={visible.length === 0}
          >
            Select all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMany(visible, false);
            }}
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
              <SectionLabel>Recently used</SectionLabel>
              <DataList>{top.map(row)}</DataList>
            </>
          )}
          {top.length > 0 && rest.length > 0 && (
            <SectionLabel>Other servers</SectionLabel>
          )}
          {rest.length > 0 && <DataList>{rest.map(row)}</DataList>}
        </>
      )}
    </div>
  );
}
