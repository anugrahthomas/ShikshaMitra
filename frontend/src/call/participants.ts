/**
 * Participant search for the People panel: filter the other
 * participants by name, case-insensitive substring, trimmed. An
 * empty (or whitespace-only) query returns the list untouched, in
 * its existing order — the caller owns the sort. The helper knows
 * nothing about the self row: the panel always keeps it visible
 * and only filters the others through here.
 */
export function filterParticipants(
  peers: Array<{ socketId: string; name: string }>,
  query: string,
): Array<{ socketId: string; name: string }> {
  const q = query.trim().toLowerCase();
  if (!q) return peers;
  return peers.filter((p) => p.name.toLowerCase().includes(q));
}
