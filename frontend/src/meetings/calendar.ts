import type { OccurrenceRow } from "./dates.ts";

function calendarText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\n|\r/g, "\\n").replace(/[,;]/g, "\\$&");
}

function calendarDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function fold(line: string): string {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let segment = "";
  let size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > 75) {
      lines.push(segment);
      segment = " ";
      size = 1;
    }
    segment += character;
    size += bytes;
  }
  return [...lines, segment].join("\r\n");
}

export function occurrenceCalendar(row: OccurrenceRow, link: string, now = new Date()): string {
  const { meeting, startAt, endAt, index } = row;
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ShikshaMitra//Class Schedule//EN",
    "BEGIN:VEVENT",
    `UID:${calendarText(meeting.code)}-${index}@${new URL(link).host}`,
    `DTSTAMP:${calendarDate(now)}`,
    `DTSTART:${calendarDate(startAt)}`,
    ...(endAt ? [`DTEND:${calendarDate(endAt)}`] : []),
    `SUMMARY:${calendarText(meeting.title)}`,
    `DESCRIPTION:${calendarText([meeting.description, link].filter(Boolean).join("\n"))}`,
    `URL:${link}`,
    "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", "DESCRIPTION:Class starts in 10 minutes",
    "END:VALARM", "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export function downloadOccurrenceCalendar(row: OccurrenceRow, link: string): void {
  const url = URL.createObjectURL(new Blob([occurrenceCalendar(row, link)], { type: "text/calendar;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `class-${row.meeting.code}-${row.index}.ics`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
