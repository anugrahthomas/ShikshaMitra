/**
 * Interactive whiteboard — page-list sidebar rows (pure).
 *
 * The sidebar lists the pages vertically; the rules for what each
 * row may do live here so they are testable without a DOM, and so
 * the component only renders what this function decided.
 */

import type { WhiteboardPage } from "./protocol.ts";

/** One row of the page-list sidebar. */
export interface WhiteboardPageRow {
  id: string;
  name: string;
  isCurrent: boolean;
  /** A moderator may switch to any page except the current one. */
  canSwitch: boolean;
  switchTitle: string;
  /** Moderators may delete the current page only, and never the
   *  last remaining page (the server refuses that too). */
  canDelete: boolean;
}

export const buildPageListRows = (
  pages: WhiteboardPage[],
  currentPageId: string | null,
  isModerator: boolean,
): WhiteboardPageRow[] => {
  return pages.map((page) => {
    const isCurrent = page.id === currentPageId;
    return {
      id: page.id,
      name: page.name,
      isCurrent,
      canSwitch: isModerator && !isCurrent,
      switchTitle: isModerator
        ? "Switch to " + page.name
        : "Only a host, co-host or teacher can switch pages",
      canDelete: isModerator && isCurrent && pages.length > 1,
    };
  });
};
