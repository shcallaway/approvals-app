import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
  Facts,
  type FactItem,
} from "@shcallaway/gui";

/** Internals (client, hashes, how it was decided) behind one disclosure. */
export function Details({ items }: { items: Array<FactItem | null> }) {
  const shown = items.filter((item) => item !== null);
  if (shown.length === 0) return null;
  return (
    <Disclosure>
      <DisclosureTrigger>Details</DisclosureTrigger>
      <DisclosureContent>
        <Facts items={shown} />
      </DisclosureContent>
    </Disclosure>
  );
}
