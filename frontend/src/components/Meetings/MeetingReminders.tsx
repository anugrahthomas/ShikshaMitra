import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { Link } from "react-router";
import { useGetMeetingsQuery } from "../../store/meetingsApi.ts";
import { flattenOccurrences } from "../../meetings/dates.ts";
import { dismissReminder, dueReminders, useReminders } from "../../meetings/reminders.ts";

export default function MeetingReminders({ userId }: { userId: string }) {
  const reminders = useReminders(userId);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!reminders.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [reminders.length]);

  const bucket = Math.floor(now / 60_000) * 60_000;
  const due = dueReminders(reminders, now);
  const { currentData } = useGetMeetingsQuery({
    from: new Date(bucket - 30 * 60_000).toISOString(),
    to: new Date(bucket + 11 * 60_000).toISOString(),
  }, { skip: !due.length });
  const scheduled = new Set(flattenOccurrences(currentData?.meetings ?? [])
    .filter(({ meeting }) => meeting.status !== "cancelled")
    .map(({ meeting, startAt }) => `${meeting.code}:${startAt.toISOString()}`));
  const visible = due.filter(({ id }) => scheduled.has(id));
  if (!visible.length) return null;
  return (
    <aside aria-label="Class reminders" className="mx-auto grid max-w-7xl gap-2 px-4 pt-4 sm:px-8">
      {visible.map((reminder) => (
        <div key={reminder.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-soft px-4 py-3 text-sm">
          <Bell size={16} className="text-accent-text" aria-hidden="true" />
          <span role="status" className="min-w-0 flex-1"><strong>{reminder.title}</strong> {now < reminder.start ? "starts soon" : "has reached its scheduled start time"}</span>
          <Link to={`/m/${encodeURIComponent(reminder.code)}`} className="text-sm font-bold text-accent-text hover:underline">Open class</Link>
          <button type="button" onClick={() => dismissReminder(userId, reminder.id)} aria-label={`Dismiss reminder for ${reminder.title}`} className="rounded-lg p-2 hover:bg-hover"><X size={16} aria-hidden="true" /></button>
        </div>
      ))}
    </aside>
  );
}
