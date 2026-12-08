/**
 * Message grouping — fold consecutive messages from the same sender
 * into one visual group so the sender name and timestamp render once.
 *
 * A group breaks when the sender changes, when more than 5 minutes
 * pass between two messages, or when the calendar day changes (so a
 * date separator can sit between the groups). Pure and unit-tested.
 */

export const CHAT_GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface ChatMessageGroup<T> {
  messages: T[];
  /** local calendar day of the first message, e.g. "2026-11-25" */
  dateKey: string;
  /** human label for the day separator row ("Today", "Yesterday", or a date) */
  dateLabel: string;
}

export function chatDayKey(at: number): string {
  const d = new Date(at);
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

export function formatChatDay(at: number): string {
  const now = new Date();
  const day = new Date(at);
  const todayKey = chatDayKey(now.getTime());
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (chatDayKey(at) === todayKey) return "Today";
  if (chatDayKey(at) === chatDayKey(yesterday.getTime())) return "Yesterday";
  return day.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

export function groupChatMessages<T extends { socketId: string; at: number }>(
  messages: readonly T[],
): ChatMessageGroup<T>[] {
  const groups: ChatMessageGroup<T>[] = [];
  for (const message of messages) {
    const last = groups.length > 0 ? groups[groups.length - 1] : undefined;
    const lastMessage = last && last.messages.length > 0 ? last.messages[last.messages.length - 1] : undefined;
    const sameSender = lastMessage !== undefined && lastMessage.socketId === message.socketId;
    const withinWindow =
      lastMessage !== undefined && message.at - lastMessage.at <= CHAT_GROUP_WINDOW_MS;
    const sameDay = lastMessage !== undefined && chatDayKey(lastMessage.at) === chatDayKey(message.at);
    if (last !== undefined && sameSender && withinWindow && sameDay) {
      last.messages.push(message);
    } else {
      groups.push({
        messages: [message],
        dateKey: chatDayKey(message.at),
        dateLabel: formatChatDay(message.at),
      });
    }
  }
  return groups;
}
