# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the label strings used in this repo. Labels are GitHub labels on issues in the private tracker repository, not statuses (see [`issue-tracker.md`](./issue-tracker.md)).

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

The strings are kept as-is so the skills find them unchanged. An issue also carries a `Status:` field in its body (`new`, `ready`, `in progress`, `review`, `blocked`, `done`, `dropped`); the status tracks where the work is, the label tracks what triage decided. They are not the same axis and must not be substituted for each other.

When a skill mentions a role (for example "apply the AFK-ready triage label"), apply the corresponding GitHub label to the issue (`gh issue edit <number> -R solo-framework/smarty-tabs-tasks --add-label <label>`).
