import { useState } from "react";
import { Download } from "lucide-react";
import type { StoredAttendanceReport } from "../../call/protocol.ts";
import { downloadAttendanceCsv, formatDurationMs, normalizeAttendanceReport, summarizeAttendance } from "../../meetings/attendance.ts";

export default function MeetingReport({ reports }: { reports: StoredAttendanceReport[] }) {
  const [selected, setSelected] = useState("");
  const source = reports.find((report) => report.startedAt === selected) ?? reports[0];
  if (!source) return null;
  const report = normalizeAttendanceReport(source);
  const summary = summarizeAttendance(report);
  const entries = [
    ["Duration", summary.duration],
    ["Participants", summary.participants],
    ["Joined after opening", summary.late],
    ["Left before close", summary.early],
  ] as const;
  return (
    <section className="space-y-4" aria-label="Meeting report">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="text-sm font-semibold">
          Session
          <select className="ui-field mt-1" value={source.startedAt} onChange={(event) => setSelected(event.target.value)}>
            {reports.map((item) => <option key={item.startedAt} value={item.startedAt}>{new Date(item.startedAt).toLocaleString()}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => downloadAttendanceCsv(report)} className="ui-button ui-button-secondary">
          <Download size={16} aria-hidden="true" /> Download CSV
        </button>
      </div>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {entries.map(([label, result]) => (
          <div className="rounded-xl bg-soft p-3" key={label}>
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            <dd className="mt-1 text-lg font-bold">{result}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">Join and exit totals count sessions at least one minute after opening or before closing.</p>
      <ul className="space-y-2">
        {report.attendees.map((item, index) => (
          <li className="flex flex-wrap justify-between gap-2 border-b border-line pb-2 text-sm" key={`${item.name}-${item.joinedAt}-${index}`}>
            <span className="font-semibold">{item.name}</span>
            <span className="text-muted">{new Date(item.joinedAt).toLocaleTimeString()} – {new Date(item.leftAt).toLocaleTimeString()} · {formatDurationMs(item.durationMs)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
