# Catalogue

The catalogue is what can be sold: products, the containers that hold them, and the points of sale that offer those containers.

## What it is

| Part | What it decides |
|---|---|
| Product | Name, price including VAT, VAT group and category |
| Container | Which products are sold together. **Its owner is the seller and gets the money.** |
| Point of sale | Which containers are offered, and how people buy there |

Each part has revisions, which [Core Concepts](/general/1-core-concepts) explains. This page is about how a change spreads.

## Rules

### Changes spread upwards

- A new product revision gives every container with that product a new revision. Each of those gives every point of sale with that container a new revision.
- Deleting a product or container does the same, without the deleted item.
- The change and everything that follows from it are saved together, or not at all.

### Containers at a point of sale

- A new point of sale belongs to an organ.
- It can offer containers of its own owner and public containers of others.
- Making a public container private removes it from the points of sale of other owners.
- An update of a point of sale names the revision that was edited. If there is a newer one, the update is refused, also when that revision came from a changed product.

### VAT groups

- A VAT group cannot be deleted while a product uses it, or while it is the `highVatGroupId` server setting.

## Why it works this way

- **The container owner is the seller:** the maker of a product and the owner of the point of sale do not matter for who gets paid. An organ can therefore sell from its own fridge at someone else's bar, if the container is public.
- **Refusing an old revision:** otherwise two people who edit the same point of sale would undo each other's changes without noticing.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Entities and revisions | `entity/product/`, `entity/container/`, `entity/point-of-sale/` |
| Products | `service/product-service.ts` |
| Containers | `service/container-service.ts` |
| Points of sale | `service/point-of-sale-service.ts` |
| VAT groups | `service/vat-group-service.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
