# Run and verify

From the project root:

```sh
npm --prefix frontend run build
npm --prefix frontend test -- --testTimeout=30000 --maxWorkers=2
npm run dev:all
```

- Open the home page signed out and check the hero, feature navigation, and room links at mobile and desktop widths.
- Use **Join with a code** to reach the form. Submit a room code and confirm the existing room route opens.
- Open an invitation link and confirm that the class lobby loads.
- Sign in with a student or teacher account and confirm that Home displays the schedule. Check the teacher's scheduling and instant-class actions.
