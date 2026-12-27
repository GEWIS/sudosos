# WebSockets

The backend uses WebSockets (Socket.IO) to tell clients about changes at once. A client joins a **room** for each kind of change it wants.

## What it is

| Room | News about |
|---|---|
| `system` | Maintenance mode. Open to everyone |
| `pos:{id}:transactions` | Purchases at one point of sale |
| `user:{id}:transactions` | Purchases of one buyer |
| `transactions:all` | All purchases |
| `terminal_payment:{id}:updates` | One card payment |
| `tasks:all` | [Background tasks](/general/4-external-integrations) |

A till also joins a room for its own QR sign-in, with `subscribe-qr-session` instead of `subscribe`.

## Rules

- Joining a room gets an answer: `{ ok: true, room }`, or `{ ok: false, room, code, message }`.
- Permissions are checked when joining and again for every event. A client that lost its access gets `room:removed` and no more events.
- A QR room of another till looks the same as one that does not exist.
- A connection keeps the token it started with. When that token expires, the client has to connect again with a new one.
- Events are sent after the change is saved.
- Every correction of a purchase raises its `version`. A deletion uses the next number. Clients can ignore an event that is older than what they have.
- When a correction changes the buyer, the previous buyer gets `transaction:reassigned`. It does not say who the new buyer is.

## Why it works this way

- **Checking for every event:** a connection can stay open for days, and rights change meanwhile.
- **Redis:** with more than one API process, Redis passes events on to clients of the other processes. Production does not start without it.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Rooms, joining and sending | `service/websocket-service.ts` |
| Access to rooms | `service/websocket/` |
