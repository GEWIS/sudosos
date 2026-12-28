# Wrapped

A Wrapped is a yearly look back at someone's purchases: how much they bought, when, and which products most.

## What it is

It is stored per user and per year, and is not computed again when someone opens it.

It is about the current calendar year. In January it is about the year before. The `WRAPPED_YEAR` environment variable overrides this.

## Rules

### Who gets one

- Active users who allow extensive data processing.
- Withdrawing that consent deletes their Wrapped of every year at once. Giving consent again only brings back the current one.

### When it is made

- Every night in December, and once more on 1 January, for everyone who may have one.
- When a user asks for the current year and there is none yet, it is made on the spot. An existing one is not replaced.

### Showing it

- The `wrappedEnabled` server setting tells clients whether to show Wrapped. It does not close the endpoints and deletes nothing.
- Turn it on after the first night in December, and off after January. A Wrapped that was made earlier in the year stays incomplete until December.

## Why it works this way

- **Days start at 06:00:** a purchase between midnight and 06:00 belongs to the evening before. The server must therefore run in Dutch time (`TZ=Europe/Amsterdam`).

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Every statistic | `entity/wrapped.ts` |
| Making and deleting | `service/wrapped-service.ts` |
| Schedule | `cron.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
