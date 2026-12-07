# Screen & Application Sharing — explain (25 Nov 2026)

## What screen sharing is in this project

When you share your screen, your browser captures what you chose — your whole screen, one application window, or one browser tab — and sends it as a video stream to everyone in the room, alongside your camera. It works through the browser built-in picker: the app asks the browser for a display capture, and the browser asks you what to share. The app never restricts the choice, so Entire Screen, Window and Tab are all there. Your camera keeps running at the same time, and your microphone is unaffected. The shared video carries no system audio, so a video you play while sharing is silent for viewers.

## What this change adds

Before this change, sharing mostly worked but failed quietly and showed little. If you denied the browser permission, or your browser could not share at all, nothing told you — the button just stayed as it was. If you double-clicked the button, two pickers could open and leave a spare share behind. And if a share failed halfway, the browser could keep showing its sharing indicator with nothing on screen.

Now, a failed start shows a red banner in plain words: blocked or cancelled, no screen selected, or not available in this browser, each with what to do next. The banner dismisses with an X and clears itself on the next try. A double-click cannot open two pickers. And a failed start always stops the capture it took, so no stray sharing indicator is left behind.

Everyone can also see who is presenting. A sky badge in the header names the presenter — You are presenting when it is you, Ana is presenting when it is someone else, and the first name plus a count when several people share at once. The shared picture itself still appears as its own tile with the sharer name and a Screen label. In list view, where most people are name rows, the person sharing gets a Sharing chip on their row, so you can tell at a glance even though their screen is not shown large.

## What is deliberately not here

Who is allowed to share is not controlled yet. Today anyone in the room — host, teacher, student or guest — can share, and several people can share at the same time. That control is part of the host-management work coming later, which will let the host decide who can share. Until then, sharing stays open to everyone, and the presenter badge shows whoever is sharing.

A share also does not take over the main stage on its own: in speaker and list view the large tile stays the speaker camera tile, and a screen tile cannot be pinned. The presenter badge is how you spot the sharer. And if your connection drops or you move to a breakout room, the share ends and you start it again by hand.
