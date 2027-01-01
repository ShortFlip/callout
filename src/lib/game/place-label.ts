/** "1st", "2nd", "3rd", then "4th" and up. A table is at most a handful, so no "21st". */
export function placeLabel(place: number): string {
  return ['1st', '2nd', '3rd'][place - 1] ?? `${place}th`;
}
