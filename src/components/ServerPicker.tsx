import {
  Button,
  Input,
  ResourceList,
  type ResourceListItem,
  SectionLabel,
} from "@shcallaway/gui";
import { useState } from "react";

/** How many recently used servers are lifted to the top. */
const RECENT_LIMIT = 6;

/** Searchable server list: recently used first, the rest A to Z. */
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

  const rows = (slugs: string[]): ResourceListItem[] =>
    slugs.map((slug) => ({
      id: slug,
      title: slug,
      ...(picked.has(slug) ? { description: "Selected" } : {}),
      action: {
        label: picked.has(slug) ? "Deselect" : "Select",
        onClick: () => {
          setMany([slug], !picked.has(slug));
        },
      },
    }));

  return (
    <>
      <Input
        type="search"
        value={query}
        placeholder="Search servers"
        aria-label="Search servers"
        onChange={(e) => {
          setQuery(e.target.value);
        }}
      />
      <p>{picked.size} selected</p>
      <Button
        variant="outline"
        onClick={() => {
          setMany(visible, true);
        }}
        disabled={visible.length === 0}
      >
        Select all
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          setMany(visible, false);
        }}
        disabled={visible.length === 0}
      >
        Select none
      </Button>
      {visible.length === 0 ? (
        <p>No server matches “{query.trim()}”.</p>
      ) : (
        <>
          {top.length > 0 && (
            <>
              <SectionLabel>Recently used</SectionLabel>
              <ResourceList items={rows(top)} aria-label="Recently used" />
            </>
          )}
          {top.length > 0 && rest.length > 0 && (
            <SectionLabel>Other servers</SectionLabel>
          )}
          {rest.length > 0 && (
            <ResourceList items={rows(rest)} aria-label="Servers" />
          )}
        </>
      )}
    </>
  );
}
