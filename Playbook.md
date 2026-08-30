# DevPulse — Vibe Coding Playbook (Antigravity)

Your role in this: PM. My role: turning the README into unambiguous, phase-sized prompts so Antigravity's agent isn't guessing at anything the spec left soft. One heads-up before you start — your usual stack leans on Prisma, but this spec explicitly bans ORMs and JOINs. That's the single most likely place an agent (or muscle memory) reaches for the wrong tool, so it's called out hard in AGENTS.md.

Two companion files go with this one:
- **AGENTS.md** → drop at your project root. Antigravity reads it automatically for every agent session in the workspace.
- **SKILL.md** → move to `.agents/skills/spec-compliance-check/SKILL.md` inside the repo (create the folders). It's a self-check the agent runs before calling a route "done."

---

## 0. Before you open Antigravity
- Install Node 24 LTS (`nvm install 24`), and a local or Docker PostgreSQL 16+. Confirm `psql` connects.
- `git init` a new `devpulse-api` repo, first commit with just the README.
- Create a database, e.g. `devpulse_dev`, and note the connection string.

## 1. Set up Antigravity for this project
Open the repo folder as a workspace. Antigravity is a VS Code fork, so the usual extension marketplace applies — install:
- **SQLTools** + the PostgreSQL driver (or "PostgreSQL" by Chris Kolkman) — browse tables and run ad-hoc SQL without leaving the IDE, useful for sanity-checking what the agent actually wrote to the DB.
- **Thunder Client** or **REST Client** — fire requests at your own API as you build; save a request collection you reuse across every phase below.
- **ESLint** + **Prettier** — keeps agent output consistently formatted so diffs stay readable.
- **DotENV** — syntax highlighting for `.env` / `.env.example`.
- **Error Lens** — surfaces TypeScript errors inline while you're reviewing a diff.
- **GitLens** — you'll be reviewing a lot of agent-generated diffs; inline blame/history helps you see exactly what changed between prompts.

Pick an autonomy preset — for a graded assignment, "Review-driven development" (agent proposes, you approve before it writes) is safer than a fully autonomous preset; loosen it later once you trust the output on this repo.

## 2. Antigravity-native skill for this project
Antigravity agents load project-local `SKILL.md` files the same way they load `AGENTS.md`. Create:
```
.agents/skills/spec-compliance-check/SKILL.md
```
using the attached SKILL.md content. This gives every phase's agent a checklist to self-verify against, instead of you catching spec drift by hand after the fact.

Optional, once the API is mostly built: Antigravity also supports custom slash-commands via `.agents/workflows/*.md` (type `/` in the Agent Manager chat to see them). A `/verify` command that re-runs the spec-compliance-check skill against the whole `src/routes` folder in one shot is a nice final sweep — not needed for a first pass.

## 3. Drop AGENTS.md in the repo root
Do this before your first prompt. Once it's there you don't need to re-explain the tech stack, response envelope, or permission rules in every prompt below — just reference "per AGENTS.md" and the agent has it in context.

## 4. The build sequence
Start a **new** agent conversation per phase — keeps context focused. Review the diff, hit it with your Thunder Client collection, commit, then move on. Don't paste all of these into one giant prompt; vibe coding degrades fast on huge multi-step asks, and small verified steps compound better than one big leap.

### Phase 1 — Scaffold
```
Scaffold this Node.js + TypeScript + Express API per AGENTS.md. Set up:
- package.json with scripts: dev (watch mode), build, start, migrate
- tsconfig.json (strict mode on)
- src/config/db.ts — a pg Pool reading from env vars (pick either discrete PGHOST/PGPORT/etc. or a single DATABASE_URL, and be consistent)
- src/app.ts (express app + json middleware + a placeholder 404 handler) and src/server.ts (starts the http server)
- .env.example listing every env var used, with placeholder values
- .gitignore for node_modules, .env, dist

Don't build any routes yet — just get `npm run dev` starting a server that responds 200 on GET /health.
```

### Phase 2 — Database schema
```
Create db/migrations/001_create_users.sql and 002_create_issues.sql as raw SQL, matching the users and issues table specs in AGENTS.md exactly (column names, types, defaults, NOT NULL constraints, and CHECK constraints for the role/type/status enums). Add a migrate script that runs every .sql file in db/migrations in filename order against the pool, and records which ones have run in a small migrations_log table so it's safe to re-run. Handle updated_at auto-refresh — either a DB trigger or an application-level responsibility, your call, just be consistent for both tables.
```

### Phase 3 — Auth module
```
Implement POST /api/auth/signup and POST /api/auth/login per AGENTS.md and the README examples.
- signup: validate name/email/password/role (role optional, defaults contributor, reject anything outside contributor|maintainer with 400), check email uniqueness (400 on duplicate), hash password with bcrypt (salt rounds from env, default 10), insert, return the created user WITHOUT the password field.
- login: look up by email, bcrypt.compare, on failure return a generic 401 (don't reveal whether it was the email or the password), on success sign a JWT with {id, name, role} and return { token, user }, again excluding password.
- Add src/middleware/authenticate.ts: reads the Authorization header as the raw token (no Bearer prefix), verifies it, attaches the decoded payload to req.user, 401 on missing/invalid/expired.
Use the response envelope and status codes from AGENTS.md throughout.
```

### Phase 4 — Authorization / ownership middleware
```
Add src/middleware/authorize.ts with two pieces, reusable across the issues routes:
1. requireRole(...roles) — 403 if req.user.role isn't in the allowed list.
2. A small pure function (called inside the controller once the issue is loaded, not necessarily Express middleware) that decides, per AGENTS.md's permission matrix, whether req.user may modify a given issue: maintainer → yes always; contributor → yes only if issue.reporter_id === req.user.id AND issue.status === 'open'; else 403 if not the owner, 409 if owner but not open.
Keep this logic testable in isolation rather than inlined in the route handler.
```

### Phase 5 — Issues: create, list, get one
```
Implement:
- POST /api/issues (authenticated, any role) — title (required, ≤150 chars), description (required, ≥20 chars), type (bug|feature_request, required). reporter_id from req.user.id, status defaults to open. 400 with field-level detail in `errors` on validation failure.
- GET /api/issues (public) — supports ?sort=newest|oldest (default newest), ?type=, ?status=. No SQL JOIN — follow the no-JOIN reporter pattern in AGENTS.md to attach reporter: {id, name, role} to each issue.
- GET /api/issues/:id (public) — 404 if not found, same no-JOIN reporter attachment, single object in data.
```

### Phase 6 — Issues: update & delete
```
Implement:
- PATCH /api/issues/:id (authenticated) — accepts title/description/type from anyone permitted per the Phase 4 authorize logic; additionally accepts an optional status field but only applies it if req.user.role === 'maintainer' (see AGENTS.md spec-ambiguity note #1) — ignore a status field sent by a contributor rather than erroring, unless you'd rather 400 it; pick one and say which in your summary. 404 if the issue doesn't exist, 403/409 per the ownership rules, 400 on invalid field values.
- DELETE /api/issues/:id (maintainer only) — 403 for contributors regardless of ownership, 404 if not found, 200 with a success message (the spec's example uses 200, not 204).
Run the spec-compliance-check skill against both of these before telling me they're done.
```

### Phase 7 — Central error handling & polish
```
Add a central Express error-handling middleware (src/middleware/errorHandler.ts) as the last app.use(), so controllers can next(err) instead of hand-rolling try/catch response formatting everywhere. Unhandled errors → 500 with the standard error envelope, never leaking a stack trace or raw DB error message to the client (log the real error server-side, return a generic message to the client). Audit every route from Phases 3–6 and make sure they're using this pattern instead of duplicating try/catch logic.
```

### Phase 8 — Verification pass
```
Go through every endpoint in README.md one more time and confirm: request body shape, response shape (including the nested reporter object), status codes for every branch, and the permission matrix all match AGENTS.md. List anything you're not 100% sure about instead of silently guessing.
```

## 5. Testing as you go
Save each request from the README into your Thunder Client / REST Client collection during Phase 1, so from Phase 3 onward you're firing real requests at the running server after every phase, not just trusting the diff. A reasonable click-through order per phase: signup → login → save token → create issue as contributor A → get all/one → attempt edit as contributor B (expect 403) → login as maintainer → edit status → delete.

## 6. Git discipline
One commit per phase, message referencing the phase (e.g. `feat: auth module — signup/login/JWT middleware`). This gives you a clean rollback point if a later prompt makes a mess of an earlier phase — more likely on looser autonomy presets.

## 7. Quick reference — what "done" looks like
- Every response uses the `{success, message, data}` / `{success, message, errors}` envelope.
- Every status code matches the AGENTS.md table, including 403 vs 409 on ownership.
- No `JOIN`, no ORM import, anywhere in `src/`.
- `password` never appears in a response, ever.
- `Authorization` header is read raw, no `Bearer` prefix.
- `reporter_id` on create always comes from the JWT, never the request body.
