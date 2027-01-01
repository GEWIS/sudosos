# Overview

SudoSOS is the point of sale and internal financial system of GEWIS. It records who bought what, who owes what, and every payment in and out.

## What it does

- **Selling:** quick purchases at drinks and activities, by the buyer or by a cashier.
- **Money:** balances, top-ups, invoices, fines and payouts.
- **Reporting:** the figures that the treasurer needs for the bookkeeping.

This documentation is about the backend, which holds all rules. The apps that people use only ask it to do something.

## Who uses it

- **Members** buy, top up and look at their history.
- **Cashiers** ring up purchases for others.
- **Organs**, such as committees, sell products and manage them.
- **The treasurer and administrators** send invoices, approve payouts, hand out fines and make reports.

## Words you will see everywhere

| Word | Meaning |
|---|---|
| Transaction | A purchase: one buyer, one or more sellers |
| Transfer | Money that moves without a purchase, such as a top-up or a fine |
| Balance | What a user has or owes, computed from transactions and transfers |
| Invoice | Adds to a balance what a user or organisation then pays by bank transfer |
| Revision | One fixed version of a product, container or point of sale |
| Container | A group of products with one owner, who gets the money. For example, a fridge |
| Point of sale | A place where people buy. It offers one or more containers |
| Till | A device that runs a point of sale |
| Organ | A committee, fraternity or other group within GEWIS |

For VAT, we treat a balance as a multi-purpose voucher ([Directive (EU) 2016/1065](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L1065)). VAT is therefore due on the purchase, not on the top-up.

## Where to read on

Start with [Core Concepts](/general/core-concepts). After that, read the page of the topic you work on. The [API docs](https://sudosos.gewis.nl/api/api-docs/) describe every endpoint.
