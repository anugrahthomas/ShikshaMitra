# Sign-in redirect and error handling

- OAuth now fetches the signed-in profile with the callback token before saving the session and redirecting.
- Password and two-factor sign-in redirect when Redux receives authenticated credentials. Sign-in failures display the returned error.
- OAuth cancellation, expiry, and provider failures return to the login page with explanations.
- Auth requests and provider exchanges now have time limits. Fixed an existing callback type error that blocked the auth-service build.
