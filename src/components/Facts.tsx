import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

/** Label/value rows as a shadcn Table. */
export function Facts({
  items,
}: {
  items: Array<{ label: string; value: ReactNode }>;
}) {
  return (
    <Table>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.label}>
            <TableCell className="w-32 align-top text-muted-foreground">
              {item.label}
            </TableCell>
            <TableCell className="whitespace-normal break-words">
              {item.value}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
