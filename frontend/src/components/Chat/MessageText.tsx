import { linkifySegments } from "../../call/linkify.ts";

/**
 * Message text with http/https URLs rendered as links that open in
 * a new tab. Plain text renders unchanged.
 */
export default function MessageText({ text }: { text: string }) {
  const segments = linkifySegments(text);
  return (
    <span>
      {segments.map((segment, i) =>
        segment.kind === "url" ? (
          <a
            key={i}
            href={segment.href}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:opacity-80"
          >
            {segment.text}
          </a>
        ) : (
          <span key={i}>{segment.text}</span>
        ),
      )}
    </span>
  );
}
