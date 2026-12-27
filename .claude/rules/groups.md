---
paths:
  - 'src/zones.ts'
  - 'src/errors/fan-out.ts'
  - 'src/facades/{ata-group-union,classic-base-zone,home-ata-group,home-building,home-manager}.ts'
  - 'src/facades/{settings-union,settle-reads,settle-writes}.ts'
  - 'tests/contracts/{ata-group,settings-union}.test.ts'
  - 'tests/unit/{ata-group-union,classic-get-zones,fan-out,home-ata-group,home-building-facade,settings-union,zones}.test.ts'
---

# Groups and merged houses

The record is `.claude/decisions/groups.md`.

- A Classic zone's group is read off its units, as last synced, never from
  `/Group/Get`, which fails for buildings whose units read well. It is as
  old as the last sync or the last write, so a refresh a user asks for
  syncs first.
- Which buildings are one house is stated once, in `src/zones.ts`, for
  both hosts. `combineAtaGroups` and `combineSettingsTargets` know no
  building's name: a host chooses what it lists and resolves the facades.
- A merged value is told by its prefix and looked up whole among the
  pairs, never split: a Home id may hold underscores.
- Tag the names that could not merge after the sort, which keys on the
  untagged ones.
- A combined read fails closed: the first failed `Result`, in group order,
  comes back unchanged. Half a house shown as the whole is a wrong answer.
- A combined write goes to every group at once, with no rollback, so a
  rejected one may have landed in part. One failure is thrown as itself,
  several as one `AggregateError` in group order. A group's
  `NoChangesError` counts as a success.
- `labels` names the failures by position, in the order of the groups.
  Nothing here checks that order.
- A named failure is a plain `Error`, whose class and fields are on
  `cause`: a host tells failures apart there, never by the text.
- `failureMessage` alone says what a thrown value says. An object that is
  no `Error` is named by its type and never read: it could hold a
  credential.
- `labelFailure` and `toError` stay out of the root barrel.
