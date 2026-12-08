# Verification

Run from the repository root:

```sh
npm --prefix frontend run build
npm --prefix frontend test -- --maxWorkers=2
npm --prefix backend/services/auth-service run build
npm --prefix backend/services/auth-service test -- --maxWorkers=2
```

With the gateway and auth service running, open the frontend using its configured origin. Sign in with email and test any two-factor prompt. Test Google or GitHub from Login and from a class lobby. Cancelling provider consent should return to Login with a message.

The repository's local OAuth settings use the HTTPS frontend on port 5173 and HTTPS gateway on port 3000.
