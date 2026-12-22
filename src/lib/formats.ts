const timeFormatter = new Intl.DateTimeFormat("es-CU", { hour: "2-digit", minute: "2-digit" });
const dateFormatter = new Intl.DateTimeFormat("es-CU", { day: "2-digit", month: "short", year: "numeric" });

export function timeLabel(timestamp: number): string {
  return timeFormatter.format(timestamp);
}

export function dateLabel(timestamp: number): string {
  return dateFormatter.format(timestamp);
}
