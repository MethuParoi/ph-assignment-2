---
name: spec-compliance-check
description: Use before marking any DevPulse endpoint "done" — verifies the implementation against the exact request/response shapes, status codes, and permission rules in AGENTS.md and the original README spec.
---

# Spec Compliance Check

Place this file at `.agents/skills/spec-compliance-check/SKILL.md` in the project so every agent session in Antigravity can load it. Run this checklist against the relevant AGENTS.md / README.md section before reporting a route as complete:

1. **Shape** — does the success response match `{ success, message, data }` exactly, with the same field names/nesting as the spec's example (e.g. `reporter: { id, name, role }` nested inside each issue, not a flat `reporter_id`)?
2. **Status codes** — does every branch (happy path, validation failure, auth failure, not-found, conflict) return the code from AGENTS.md's status table, not a default guess?
3. **Auth header** — confirm the code reads `req.headers.authorization` as the raw token, not stripping a `Bearer ` prefix that was never specified.
4. **No leakage** — grep the response-building code path for `password` — it must never appear in any response object, even nested.
5. **No JOIN / no ORM** — grep new/changed files for `JOIN`, `prisma`, `sequelize`, `knex`, `typeorm` — none should appear.
6. **Ownership/role** — for issue mutations, confirm the three-way branch (maintainer / owning contributor+open / anyone else) maps to 200 / 403 / 409, not just a binary check.
7. **Validation** — title ≤150 chars, description ≥20 chars, enum fields rejected with 400 if out of range — confirm each has an explicit check rather than relying on a DB constraint to throw an unhandled error.

If any item fails, fix it before reporting completion — don't ask the user to double-check unless the spec itself is genuinely ambiguous (see AGENTS.md's "Spec ambiguities" section).
