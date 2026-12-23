# POS checkout references

These are viewport captures of the existing POS at `9de4355d`, not React test results. Both runs start from the same synthetic SQLite snapshot: three tills, 30 illustrated products in five categories, promotions, varied balances and recent orders. Chromium used one pixel per CSS pixel. Compare the same state across columns, especially the bottom of the cart and product grid.

Buyer authentication differs from till pairing. The guest flow has a configured till and no selected buyer. The cashier flow assigns a member without asking that buyer for a PIN. Neither is an unconfigured device.

| Journey | State | Till (1280 x 1024) | Tablet (1333 x 800) |
| --- | --- | --- |
| Setup | No till token | [1280x1024](./1280x1024/pos-unconfigured.png) | [1333x800](./1333x800/pos-unconfigured.png) |
| Setup | Empty configuration list before provisioning | [1280x1024](./1280x1024/pos-select.png) | [1333x800](./1333x800/pos-select.png) |
| Setup | Switch between Bar, Terrace and Cafe | [1280x1024](./1280x1024/pos-switch.png) | [1333x800](./1333x800/pos-switch.png) |
| Member | PIN keypad on Bar | [1280x1024](./1280x1024/pos-unlock.png) | [1333x800](./1333x800/pos-unlock.png) |
| Member | Opening balance EUR 43.15 and three orders | [1280x1024](./1280x1024/pos-history.png) | [1333x800](./1333x800/pos-history.png) |
| Member | Four lines, seven items, EUR 9.35 | [1280x1024](./1280x1024/pos-checkout.png) | [1333x800](./1333x800/pos-checkout.png) |
| Member | Switch to Snacks with cart intact | [1280x1024](./1280x1024/pos-category.png) | [1333x800](./1333x800/pos-category.png) |
| Member | Three-second checkout countdown | [1280x1024](./1280x1024/pos-pending.png) | [1333x800](./1333x800/pos-pending.png) |
| Member | After unlocking again: new order and EUR 33.80 | [1280x1024](./1280x1024/pos-completed.png) | [1333x800](./1333x800/pos-completed.png) |
| Guest | No buyer selected on Terrace, EUR 13.35 | [1280x1024](./1280x1024/pos-guest-checkout.png) | [1333x800](./1333x800/pos-guest-checkout.png) |
| Guest | Card dialog while reader lookup is held | [1280x1024](./1280x1024/pos-guest-pending.png) | [1333x800](./1333x800/pos-guest-pending.png) |
| Guest | Card payments disabled on the test server | [1280x1024](./1280x1024/pos-guest-error.png) | [1333x800](./1333x800/pos-guest-error.png) |
| Cashier | Member search with cart intact | [1280x1024](./1280x1024/pos-buyer-selection.png) | [1333x800](./1333x800/pos-buyer-selection.png) |
| Cashier | Order assigned to Elias | [1280x1024](./1280x1024/pos-cashier-checkout.png) | [1333x800](./1333x800/pos-cashier-checkout.png) |
| Cashier | Select who records the sale | [1280x1024](./1280x1024/pos-cashier-selection.png) | [1333x800](./1333x800/pos-cashier-selection.png) |
| Cashier | Fifteen members, slots 4 and 9 empty | [1280x1024](./1280x1024/pos-cashier-selection-15.png) | |
| Cashier | After the member sale: till resets to no buyer | [1280x1024](./1280x1024/pos-guest-history.png) | [1333x800](./1333x800/pos-guest-history.png) |
| Restrictions | Underage notice with a non-alcoholic order | [1280x1024](./1280x1024/pos-restricted.png) | [1333x800](./1333x800/pos-restricted.png) |
| Restrictions | EUR 2.35 available for a EUR 5.60 order, debt not allowed | [1280x1024](./1280x1024/pos-low-balance.png) | [1333x800](./1333x800/pos-low-balance.png) |

The test harness provisioned each till through the local API. It delayed the guest reader lookup for the pending capture, then released it unchanged. No card payment succeeded and no external provider was contacted. The completed sales used member balances.

The fifteen-member capture was added on 2026-12-24 from a separate synthetic snapshot: 17 organ members, of which two were removed. It uses the default product image.
