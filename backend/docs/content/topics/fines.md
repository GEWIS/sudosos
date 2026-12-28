# Fines

A fine is a charge for someone who stays in debt. Fines are handed out in rounds that an administrator starts, usually once a week.

## What it is

- A **fine handout** is one round. It holds the fines of everyone who was fined in it.
- A **fine** is a transfer from the user to outside SudoSOS.
- A **fine group** holds the fines of one user since their previous group closed. It also holds the waivers.
- A **waiver** is a transfer back to the user that cancels all or part of the fines in the group.

## Rules

### Who gets a fine or a warning

- Someone with a debt of at least €5 on a date is eligible for a fine on that date.
- A round compares two dates: an earlier date, usually the previous round, and now. Users eligible on both dates get a fine. Users eligible only now get a warning by email.
- The client builds these two lists and sends each in its own request. The backend checks the debt of everyone in each list, but not that the dates fit together or that the two lists are disjoint.
- The list of eligible users covers members and local users, also inactive ones, unless the caller asks for other types. It comes in pages, so a client has to fetch them all before it hands out fines.
- Separately, a debt reminder email can be sent to anyone with a negative balance, without mentioning fines.

### Handing out

- A fine is €1 for every full €5 of debt on the earlier date, with a maximum of €5. Someone who stays in debt gets a new fine every round.
- The backend locks the users and checks them again. Anyone who no longer has a debt of €5 is skipped and gets no email.
- A round is refused if another one was handed out after its earlier date. To run a round again, delete the first one.
- A round without fines is stored too, so the next round knows when this one was.

### Paying and waiving

- When the balance of a user is back at €0 or more, their fine group closes. This happens after an incoming transfer, after a purchase is corrected or deleted, or after a fine is deleted. A later fine starts a new group.
- An administrator can waive an open fine group up to a total amount, above €0 and at most the fines in the group. A higher total adds a transfer for the difference. A lower total removes unreported waivers and creates a transfer for any unreported remainder, keeping reported waivers intact.
- Waiving all fines closes the group too.

### Deleting

- Deleting a fine or a whole round also deletes its transfers. If the waivers are then equal to the fines that are left, the group closes; if they are higher, unreported waivers are lowered or removed to match. Deleting the last fine removes the group and its waivers.
- Fines of a deleted user cannot be deleted, because that would put money on a closed account. One deleted user blocks deleting the whole round. The other fines can still be deleted one by one.
- Fines and waivers in a [stored report](/topics/stored-reports) are protected.

## Why it works this way

- **Two dates:** someone who went into debt last night first gets a warning and time to pay.
- **Check again when handing out:** people pay between the moment the list is made and the moment it is confirmed.
- **One round per period:** two administrators, or a double click, would otherwise fine everyone twice.
- **Every waiver is its own transfer:** a report may already contain the earlier ones.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Fines, groups and handouts | `entity/fine/` |
| Rounds, warnings, reminders, waivers and deleting | `service/debtor-service.ts` |
| Closing the group after a payment | `subscriber/transfer-subscriber.ts` |
| Closing the group after a purchase change | `service/transaction-service.ts` |
| Fine and report endpoints | `controller/debtor-controller.ts` |
| Waiving endpoint | `controller/user-controller.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
