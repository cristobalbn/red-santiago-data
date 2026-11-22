const TIME_ZONE = "America/Santiago";

const dateTime = new Intl.DateTimeFormat("es-CL", {
  timeZone: TIME_ZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

const integer = new Intl.NumberFormat("es-CL");

export function formatDateTime(value: Date): string {
  return dateTime.format(value);
}

export function formatNumber(value: number): string {
  return integer.format(value);
}

/** Human duration between two instants, e.g. "21 min 4 s". */
export function formatDuration(start: Date, end: Date | null): string {
  if (!end) return "—";
  const seconds = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds} s`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min ${seconds % 60} s`;
  return `${hours} h ${minutes % 60} min`;
}
