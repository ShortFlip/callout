/** A night's date as History shows it: "Saturday, December 27". */
export function formatNightDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}
