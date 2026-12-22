/** The message of a thrown value of unknown type. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
