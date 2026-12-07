# Run and verify

From the project root:

```sh
npm --prefix frontend run build
npm --prefix frontend test -- --testTimeout=30000 --maxWorkers=2
npm run dev:all
```

- Open Home signed out at mobile and desktop widths. Switch the caption example, expand the FAQ, and follow its section links.
- Switch themes using the header button. Reload, then open Sign in and return to Home to check that the choice persists.
- Clear the browser’s stored appearance preference to check that the theme follows the device setting again.
