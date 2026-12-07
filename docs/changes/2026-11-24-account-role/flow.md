# Account role — flow

## Where the role lives

  Prisma User.role ("teacher" | "student", default "student")
    | userStore.toUser carries it; old rows read back as student
    v
  publicUser includes role
    | /me, login, signup responses; PATCH /me writes it (zod enum)
    v
  Frontend store: auth.user.role (RTK Query getMe / updateMe)
    | Dashboard profile select saves it with name/phone
    v
  CallPage at join: classroomRole = store.auth.user?.role ?? "student"
    | guests have no user, so they join as student
    v
  engine.join() -> join-room { ..., role: classroomRole }
    | media-service: first peer is host, else the asked role
    v
  Header badge and People list show the role as before.

## Changing the role

  Dashboard -> Profile -> "Join meetings as" -> Save
    | PATCH /me { role } -> updateUser -> publicUser in the response
    | updateMe invalidates the Me tag -> getMe refetches -> the store
    | holds the new role for the next join
    v
  The change applies to the next join, not a call already in progress:
  the in-call role is fixed at join-room time, and only the host can
  change it mid-call from People.
