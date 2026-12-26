# Background tasks and user sync

This Operations page depends on [the task API in #54](https://github.com/GEWIS/sudosos/pull/54).
The API worker runs the job independently of the browser. Closing a tab must
neither cancel the job nor start another one on return.

## Acceptance scenarios

* **A maintainer finds a failed delivery.** Someone with `get:all:Task:*`
  opens Background tasks. They can filter by status and task type, page
  newest first and expand a row to inspect timing, attempts and a safe failure
  category. Counts cover the whole queue. A dropped connection preserves the
  last page and refreshes it when the subscription returns.
* **A maintainer retries a notification.** Only a reader who also has
  `retry:all:Task:*` can retry a failed notification. Disable another submission
  while waiting. Refresh the list and totals even when another operator got
  there first. Sync runs have no retry action in this list.
* **An administrator checks a preview.** The User sync page requires
  `update:all:User:*` independently. It preserves the source selector. Run
  preview starts one read-only task. Its URL includes the task id so reopening
  can resume polling without a second POST. Stop at success or failure.
  Show aggregate progress and read one page of the selected outcome tab.
  Expiry or a failed source must never look like an empty successful preview.
* **A seller cannot inspect other accounts.** The navigation hides both pages,
  direct links show an access error and the API refuses both operations.

Use the Backoffice page header, compact controls, table and pagination footer.
Keep the selected page and filters in router search parameters. Task updates
invalidate the list through the authenticated live client. The preview works
even when the live client is disconnected.
