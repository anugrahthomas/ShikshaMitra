# Implementation notes

The meetings service persists the format for each class. The media service checks publication permissions independently of the frontend, including who can submit audio for captions. Audience members can request the floor with Raise hand. Presenter access lasts for the current connection. Staged audience clients request the lowest simulcast camera layer when available. Q&A lives in the SFU room and sends incremental updates. Question text, vote totals, and answers remain available while the room is active.

Recording playback uses a short-lived recording-specific URL that requires an authenticated attendee or recording owner. Metadata for newly saved recordings stays with the MP4 in the configured recording volume across service restarts. The playback route serves the MP4 with byte-range support. Existing stored attendance reports remain readable, and the new collection keeps one report per completed session. The report selector shows up to 50 recent runs with session duration and counts of late joins and early exits.

Calendar files represent the selected occurrence, including its link and ten-minute alarm. In-app reminders are saved per account in the current browser and need an open, connected workspace. The calendar app handles imported alarms. Green-screen effects process video on the user’s device before sending the result to the live room.
