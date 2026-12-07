# Sign-in flow

1. For email sign-in, the login response supplies credentials or requests two-factor verification. Successful credentials take the user to the requested class lobby or Home.
2. For social sign-in, the provider returns to the auth service. The app callback validates the new access token by requesting the profile, saves the session, then navigates.
3. An expired or interrupted callback returns to Login with a message and a fresh attempt can be started there.
