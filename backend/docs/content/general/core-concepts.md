# Core Concepts

These are the ideas that the rest of SudoSOS is built on. Each topic has its own page with the detailed rules.

## Accounts

Every person, organ and system is a `User`. Most have a balance, but points of sale and API keys do not. The type says what kind:

| Type | What it is |
|---|---|
| `MEMBER` | A GEWIS member, who signs in through GEWIS |
| `LOCAL_USER` | Someone who is not a member, with a password in SudoSOS |
| `LOCAL_ADMIN` | An administrator account with a password in SudoSOS |
| `ORGAN` | A committee, fraternity or board. Organs sell |
| `INVOICE` | An account that pays by invoice |
| `POINT_OF_SALE` | The account that a till signs in with |
| `INTEGRATION` | Another system, managed in AD |
| `API_KEY` | The account behind an [API key](/topics/api-keys) |

See [Accounts](/topics/accounts) for closing, reopening and inactive accounts.

## Money

Amounts are whole cents, never fractions. The code uses the Dinero library for them.

Prices include VAT. Each product revision has a VAT group, so a purchase always keeps the VAT rate of that moment.

VAT is rounded **per unit** and then multiplied by the quantity. Invoices, seller payouts, sales reports and transaction PDFs all do this, so their amounts agree. The fine report, the administrative cost report and the write-off PDF split one total amount instead. Do not change either rule. It would change documents that were already issued.

## Transactions

A transaction is a purchase. It has three levels:

| Level | What it holds |
|---|---|
| `Transaction` | One buyer, the person who rang it up, and the point of sale |
| `SubTransaction` | The part from one container, with one seller |
| `SubTransactionRow` | One product revision and a quantity |

**The owner of the container is the seller.** The maker of the product and the owner of the point of sale do not matter. One purchase can therefore pay several sellers.

See [Purchases](/topics/purchases).

## Transfers

A transfer moves money without a purchase. One side can be empty, which means outside SudoSOS:

| From | To | Examples |
|---|---|---|
| Outside | User | Deposit, invoice, waived fine, write-off |
| User | Outside | Payout, fine, administrative cost |
| User | User | A correction by hand |

A transfer has no type. Its category follows from the record that points to it, such as a deposit or a fine. A reversal has a category of its own. Any other transfer without a record was made by hand.

### Undoing a transfer

- A transfer that was made by hand is **reversed**, not removed. A second transfer sends the same amount back, dated now. Both stay visible, and past balances do not change.
- A transfer can be reversed once, and a reversal cannot be reversed. Transfers of a deleted user cannot be reversed either.
- A transfer that belongs to another record can only be undone through that record, if that record can be undone.
- A reversal has no PDF.

## Balance

A balance is not a stored fact. It is the sum of everything a user bought, sold, received and paid.

To keep this fast, `balance_period` holds the totals of closed days and months. It is a cache and can always be built again. Code that changes or removes an existing transaction or transfer has to clear it. [Architecture](/general/3-system-architecture) explains how.

## Revisions

Products, containers and points of sale change, but old purchases must not. A change therefore makes a new **revision**, and the old one stays as it was. A purchase points to the revisions of that moment, so its price and VAT never change.

See [Catalogue](/topics/catalogue) for how a change spreads.

## Permissions

A role is a set of permissions. A permission has four parts, written as `action:relation:entity:attributes`:

| Part | Meaning | Examples |
|---|---|---|
| Action | What someone does | `get`, `create`, `update`, `delete`, `notify` |
| Relation | Whose record it is | `own`, `organ`, `public`, `all` |
| Entity | What kind of record | `Invoice`, `Transaction` |
| Attributes | Which fields | `*` for all fields |

The backend works out the relation for every request, usually from the stored record. `rbac/permission-vocabulary.ts` lists every permission that exists.

See [Roles](/topics/roles) for where roles come from.

## Keeping history

Financial history should stay visible, also when something was wrong:

- Transfers made by hand and seller payouts are reversed. Invoices and stored reports are cancelled. All of them stay visible.
- Purchases are the exception. Until they are invoiced, paid out or paid by card, they can be corrected and deleted. The [audit log](/general/3-system-architecture) keeps what they were.
- Fines and administrative costs can still be deleted, unless they are in a [stored report](/topics/stored-reports) or belong to a deleted user (a fine also cannot be deleted if the remaining fines would drop below a waiver covered by a stored report).
- Accounts are marked as deleted, never removed.
