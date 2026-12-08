/**
 * Linkify — split plain message text into text/url segments.
 *
 * Only http/https URLs are linked. Trailing punctuation (a full stop,
 * comma, closing bracket and friends at the end of a sentence) is kept
 * out of the URL so "see https://example.com." links the address, not
 * the sentence stop. Pure and unit-tested.
 */

export type LinkSegment =
  | { kind: "text"; text: string }
  | { kind: "url"; text: string; href: string };

const URL_PATTERN = /https?:\/\/[^\s]+/g;
const TRAILING_PUNCT = ".,;:!?)]}";

export function linkifySegments(text: string): LinkSegment[] {
  if (!text) return [];
  const segments: LinkSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  URL_PATTERN.lastIndex = 0;
  while ((match = URL_PATTERN.exec(text)) !== null) {
    const raw = match[0];
    let end = raw.length;
    while (end > 0 && TRAILING_PUNCT.indexOf(raw.charAt(end - 1)) !== -1) {
      end -= 1;
    }
    const url = raw.slice(0, end);
    const trailing = raw.slice(end);
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }
    if (url.length > 0) {
      segments.push({ kind: "url", text: url, href: url });
    }
    lastIndex = match.index + end;
    if (trailing.length > 0) {
      segments.push({ kind: "text", text: trailing });
      lastIndex = match.index + raw.length;
    }
  }
  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }
  if (segments.length === 0) {
    segments.push({ kind: "text", text });
  }
  return segments;
}
