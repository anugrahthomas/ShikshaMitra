# Running the classroom interface

From the project root, run:

```sh
npm --prefix frontend test
npm --prefix frontend run build
npm run dev:all
```

The development server uses port 5173. The frontend needs the project’s configured services for sign-in, classes, and live calls.

Check guest room entry, teacher and student home screens, schedule filters, a protected invitation, and the live toolbar at desktop and mobile widths. In the lobby, start and stop the camera preview, then join and verify that the preview stream is released.
