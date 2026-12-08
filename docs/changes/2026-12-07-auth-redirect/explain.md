# Session behavior

Startup session restore skips the OAuth callback page. An OAuth profile fetch sends the newly issued token directly and avoids reuse of the startup profile query. Profile results from an older session cannot replace a newer user's profile.

A pending cookie rotation finishes before a password sign-in or logout changes the cookie. New refreshes are held during those requests. Invalid login credentials return their original error instead of triggering a refresh.
