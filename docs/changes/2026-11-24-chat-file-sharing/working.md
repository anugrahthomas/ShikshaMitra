# Chat file sharing — how to run and check it

## Steps (user runs these)

1. Install the new media-service dependency (multer):
     cd backend/services/media-service
     npm install
   Expect: installs multer + @types/multer; no errors. The mediasoup
   worker does not rebuild for this (multer is plain JS).
2. Restart the media-service (tsx watch picks up the new files, but the
   new dependency needs a fresh start):
     npm run dev
   Expect: "media-service listening on :4001" with no fatal error.
3. Restart the frontend dev server if it is not already running with
   hot reload (Vite picks up the new files automatically).
4. Run the tests:
     cd backend/services/media-service && npm test
     cd frontend && npm test
   Expect: media-service chatFiles suite 10 tests pass; frontend
   chatFiles suite 7 tests pass and callSlice 15 tests pass.
5. Two-tab check: join the same room in two tabs. In tab A open the
   chat, click the paperclip, pick an image (a PNG under 10 MB).
   Expect in both tabs: the image message appears with a thumbnail;
   clicking it opens the full image. Then send a PDF the same way.
   Expect in both tabs: a download row with the name and size;
   clicking it downloads the file with its original name.
6. Negative checks (same room): try a file over 10 MB and a .exe.
   Expect: the panel shows "file must be at most 10 MB" / "that file
   type is not allowed" and nothing is sent to the room.
7. Cleanup check: before leaving, copy a shared file's download link
   (right-click the thumbnail or download row). Leave the room in both
   tabs (or close them), then open the copied link.
   Expect 404. The uploads dir (backend/services/media-service/
   uploads/chat-files) should be empty.

## Quick curl check (no browser needed)

Join a room first (you need a live socket id), then:
  curl -k -F file=@/path/to/photo.png -F roomId=ROOM -F socketId=SOCKET https://localhost:3000/api/media/chat-files
Expect 201 with the file record. Then:
  curl -k https://localhost:3000/api/media/chat-files/<id> -o photo.png
Expect the file back. A wrong roomId/socketId pair answers 403.
