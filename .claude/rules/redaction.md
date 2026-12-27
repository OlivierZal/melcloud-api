---
paths:
  - 'src/{http,observability}/**'
  - 'src/types/**'
  - 'src/validation/**'
  - 'tests/unit/{http-client,observability}.test.ts'
---

# Redaction

The engine is api-core's. The vocabulary is ours, bound once in
`src/observability/context.ts` and handed to every seat. The record is
`.claude/decisions/redaction.md`.

- A new wire field that names a secret joins the credential keys. One that
  a person typed, or that points at a person or a home (an address,
  coordinates, a MAC or IP address), joins `PERSONAL_DATA_KEYS`. Never
  filter at a log site.
- `name` is personal everywhere but directly under `settings`, where Home
  names a setting with it (`NOT_PERSONAL_UNDER`). Never turn that into a
  list of the places where `name` is personal.
- Kept in clear, as trades: `SerialNumber`, the ids of accounts and units,
  the country, and `Location`, which is also the HTTP header a sign-in
  diagnosis reads.
- `response.data` is typed `unknown`: a failed body is a diagnosis, never
  a contract, and it may echo the credential just refused.
