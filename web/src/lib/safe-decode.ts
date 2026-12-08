/** A malformed escape in the URL is just a code that matches nothing, not a server error. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
