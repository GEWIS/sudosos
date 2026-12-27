# Releasing the background task queue

The first release with the `task` table replaces the BullMQ queue `mail-queue`. Delete this file after that release. [Background tasks](./content/technical/background-tasks.md) describes how the queue works.

- Let the old workers empty `mail-queue` before you remove them. The migration starts with an empty queue.
- Give the API processes the same LDAP and GEWISDB configuration as the scheduled jobs. They now run the workers.
- To roll back, first stop everything that adds tasks and let the workers finish. The rollback drops the table with all waiting tasks.
