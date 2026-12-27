/** A night's date as History and Home show it: "Sat, Dec 27". */
export function formatNightDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
