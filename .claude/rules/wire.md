---
paths:
  - 'src/{types,validation}/**'
  - 'src/entities/**'
  - 'src/{atw-state,constants,enum-mappings}.ts'
  - 'src/api/{classic-types,home-types}.ts'
  - 'tests/contracts/{atw-state,settings-table-names}.test.ts'
  - 'tests/unit/{enum-mappings,validation}.test.ts'
---

# The wire boundary

The record is `.claude/decisions/wire.md`.

- Wire names stay MELCloud's, keys and values alike. After a rename of our
  own names, read its diff for string literals: one renamed three table
  names, and seven months of reads asked for tables that do not exist.
- A read closes a vocabulary only where this library consumes the value:
  the Classic `Type`, `LabelType`, the OAuth `token_type`. Anything else
  is a `string`, so that a new word never breaks a sync.
- The Classic listing validates each device apart and drops what it cannot
  model, never in silence: one line per cycle names every id, and tells a
  model newer than this release from a malformed header.
- A `/context` that drifts from the strict schema is salvaged device by
  device, and reported as a streak on the paths that failed.
- A refused payload names its paths, never the values received: these
  bodies hold credentials and personal data.
- A unit's capability is a flag in a uniform payload (`HasZone2`,
  `CanCool`). It is a nullable read, and a guard on the write. heatzy-api
  puts it in its types because its payload changes with the product; that
  does not cross.
- The operating mode 5 is the freeze stat, the frost protection of the
  installation, and no defrost cycle. Its value stays `'defrost'`: Homey
  flows have it stored.
- An id is branded in one place, the schema that reads it. A lookup a host
  calls takes a plain `number`.
- A new field may be a secret or personal: `redaction.md`.
