# Auth Module 2 — how to run and check it

## Steps (user runs these)

1. Install the new dependencies and regenerate the Prisma client:
     cd backend/services/auth-service && npm install && npx prisma generate && npx prisma db push
   Expect: install succeeds (otplib, qrcode); prisma generate writes the
   client; db push creates the Invite collection and the new fields.
   (Mongo must still be the rs0 replica set.)
2. Restart everything:
     npm run dev:all
   Expect: the auth-service starts without a JWT_SECRET error; the
   email-service restarts with the new invite template.
3. Run the tests:
     cd backend/services/auth-service && npm test
     cd frontend && npm test
   Expect: auth-service twoFactor 3 + deviceAndImport 6 tests pass;
   auth.test.ts passes with the new publicUser fields; frontend
   authSlice 4 tests pass.
4. Two-factor auth: log in, open Dashboard → Security → Set up 2FA.
   Expect: a QR code appears; scan it in an authenticator app, enter
   the 6-digit code, and 10 backup codes are shown once. Log out and
   log in again — after the password, the 2FA step appears; a wrong
   code is rejected.
5. Sessions: log in from a second browser (or a second device).
   Expect: Dashboard → Sessions & devices lists both, with the
   current one flagged; Revoke on the other one logs that browser out
   (its next API call gets a 401 and lands on the login page).
6. Suspension: as a teacher, open Dashboard → Manage users, suspend a
   test account.
   Expect: that account cannot log in (403 "account suspended") and
   its sessions are revoked.
7. Invitation: as a teacher, invite an email as Teacher.
   Expect: the invite email arrives with a signup link; opening it
   pre-fills the email and says "invited as a teacher"; the account
   starts verified with the teacher role. The same link used twice
   fails.
8. CSV import: as a teacher, download the template from Manage users,
   fill two rows, upload.
   Expect: both accounts are created, verification emails are sent,
   and the result lists what was created/skipped/errored.
9. Phone verification (dev provider): save a phone number in the
   profile, then Dashboard → Security → Send verification code.
   Expect: the code appears in the auth-service log (SMS_PROVIDER=dev
   logs it); entering it marks the phone verified. With real texts,
   set SMS_PROVIDER=twilio + the three TWILIO_* values in .env.
