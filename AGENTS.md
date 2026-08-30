# AGENTS.md

## Project
DevPulse — an internal tech issue/feature tracker API. Contributors report bugs and feature requests; maintainers triage and resolve them.

## Stack — fixed, do not swap
| Layer | Choice | Constraint |
|---|---|---|
| Runtime | Node.js | 24.x LTS or higher |
| Language | TypeScript | latest **stable** release only — never a beta/RC |
| Web framework | Express.js | one router per resource, mounted under `/api` |
| Database | PostgreSQL | native `pg` driver only |
| Data access | raw SQL via `pool.query()` | **no ORM, no query builder, no SQL JOIN — ever** |
| Password hashing | `bcrypt` | salt rounds 8–12 |
| Auth tokens | `jsonwebtoken` | standard JWT |

Do not introduce Prisma, TypeORM, Sequelize, Knex, or any query builder — even for "just this one query." If a JOIN would be convenient, that's the signal to run two queries and stitch the result in application code instead.

## Folder layout
```
src/
  config/         # db pool, env loader
  routes/         # one file per resource: auth.routes.ts, issues.routes.ts
  controllers/    # request/response handling only
  db/             # raw SQL functions, one per query, grouped by table
  middleware/     # authenticate.ts, authorize.ts, errorHandler.ts
  types/          # shared TS types/interfaces
  utils/          # response envelope helpers, http-status constants
  app.ts
  server.ts
db/migrations/    # plain numbered .sql files
.env.example
```

## Response envelope — every route, no exceptions
- Success: `{ "success": true, "message": "...", "data": ... }`
- Error: `{ "success": false, "message": "...", "errors": ... }`

Build one shared helper (`sendSuccess(res, status, message, data)` / `sendError(...)`) and use it everywhere instead of hand-writing the object per route.

## HTTP status codes — use exactly this mapping
`200` GET/PATCH/PUT/DELETE ok · `201` POST created · `204` DELETE no body · `400` validation/bad input/duplicate · `401` missing/expired/invalid JWT · `403` valid JWT, wrong role/ownership · `404` not found · `409` business-logic conflict (e.g. editing a resolved issue) · `500` unexpected server/DB error.

## Auth rules
- `Authorization` header carries the **raw token** — `Authorization: <token>`, NOT `Authorization: Bearer <token>`. Keep this exact in the middleware and in any test scripts.
- JWT payload: `{ id, name, role }`.
- Password is hashed on signup, compared with `bcrypt.compare` on login, and is never present in any response body, log line, or error message.
- Missing / invalid signature / expired token → `401`.
- Role checks happen in middleware, after authentication, before the controller runs.

## Data rules
- `users.role` ∈ `contributor` | `maintainer`, default `contributor`.
- `issues.type` ∈ `bug` | `feature_request` — required.
- `issues.status` ∈ `open` | `in_progress` | `resolved`, default `open`.
- `title` ≤ 150 chars, required. `description` ≥ 20 chars, required.
- `reporter_id` is never read from the request body — always `req.user.id` from the verified JWT.
- No FK constraint on `reporter_id`; validate in application code if needed.
- `created_at` / `updated_at` are set by the database layer, not the client.

## No-JOIN reporter pattern (GET /issues and GET /issues/:id)
1. Query `issues` (with whatever filter/sort applies).
2. Collect the distinct `reporter_id`s from the result.
3. One query: `SELECT id, name, role FROM users WHERE id = ANY($1)`.
4. Merge in application code into a `reporter: { id, name, role }` object per issue.

## Permission matrix
| Action | contributor | maintainer |
|---|---|---|
| Register / login | ✅ | ✅ |
| Create issue | ✅ | ✅ |
| View all / one issue | ✅ (public, no auth) | ✅ |
| Update own issue, only while `open` | ✅ | ✅ (any issue, any status) |
| Update someone else's issue | ❌ → 403 | ✅ |
| Update own issue once `in_progress`/`resolved` | ❌ → 409 | ✅ |
| Change `status` field directly | ❌ | ✅ |
| Delete issue | ❌ → 403 | ✅ |

---

## 🗄️ Database Schema Design

### Table 1: `users`

| Field | Requirement (Plain Text) |
| --- | --- |
| `id` | Auto-incrementing unique identifier for each account |
| `name` | Full display name of the team member, must be provided |
| `email` | Valid login address, must be unique across all accounts, must be provided |
| `password` | Encrypted string stored securely, must be provided during registration, never returned in responses |
| `role` | Determines system access level, defaults to `contributor`, must be `contributor` or `maintainer` |
| `created_at` | Timestamp marking when the account was created, automatically generated on insert |
| `updated_at` | Timestamp marking when the account was last updated, automatically refreshed on update |

### Table 2: `issues`

| Field | Requirement (Plain Text) |
| --- | --- |
| `id` | Auto-incrementing unique identifier for each reported item |
| `title` | Short descriptive headline, must be provided, maximum 150 characters |
| `description` | Detailed explanation of the problem or suggestion, must be provided, minimum 20 characters |
| `type` | Categorizes the entry, must be either `bug` or `feature_request` |
| `status` | Current workflow state, defaults to `open`. Status must be one of: `open`, `in_progress`, `resolved` |
| `reporter_id` | References the user who submitted the issue (no foreign key constraint required; validate in application logic) |
| `created_at` | Timestamp marking when the issue was created, automatically generated on insert |
| `updated_at` | Timestamp marking when the issue was last updated, automatically refreshed on update |

---

## 🌐 API Endpoints Specification

### 🔹 Authentication Module

### 1. User Registration

**Access:** Public

**Description:** Register a new user account with contributor or maintainer role

**Endpoint**

`POST /api/auth/signup`

**Request Body**

```json
{
  "name": "John Doe",
  "email": "john.doe@devpulse.com",
  "password": "securePassword123",
  "role": "contributor"
}
```

**Success Response (201 Created)**

```json
{
  "success": true,
  "message": "User registered successfully",
  "data": {
    "id": 1,
    "name": "John Doe",
    "email": "john.doe@devpulse.com",
    "role": "contributor",
    "created_at": "2026-01-20T09:00:00Z",
    "updated_at": "2026-01-20T09:00:00Z"
  }
}
```

---

### 2. User Login

**Access:** Public

**Description:** Authenticate user and receive JWT token

**Endpoint**

`POST /api/auth/login`

**Request Body**

```json
{
  "email": "john.doe@devpulse.com",
  "password": "securePassword123"
}
```

**Success Response (200 OK)**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": 1,
      "name": "John Doe",
      "email": "john.doe@devpulse.com",
      "role": "contributor",
      "created_at": "2026-01-20T09:00:00Z",
      "updated_at": "2026-01-20T09:00:00Z"
    }
  }
}
```

> 💡 **Hint:** When signing the JWT during login, include the user's `id`, `name`, and `role` in the token payload. These fields will be needed later to identify the requester and enforce permissions.
> 

---

### 🔹 Issues Module

### 3. Create Issue

**Access:** Authenticated users (`contributor`, `maintainer`)

**Description:** Create a new bug report or feature request

**Endpoint**

`POST /api/issues`

**Headers**

```
Authorization: <JWT_TOKEN>
```

**Request Body**

```json
{
  "title": "Database connection timeout under load",
  "description": "Pool exhausts after 50+ concurrent queries, causing 500 errors",
  "type": "bug"
}
```

**Success Response (201 Created)**

```json
{
  "success": true,
  "message": "Issue created successfully",
  "data": {
    "id": 45,
    "title": "Database connection timeout under load",
    "description": "Pool exhausts after 50+ concurrent queries, causing 500 errors",
    "type": "bug",
    "status": "open",
    "reporter_id": 1,
    "created_at": "2026-01-20T10:30:00Z",
    "updated_at": "2026-01-20T10:30:00Z"
  }
}
```

> 💡 **Hint:** The `reporter_id` is extracted from the decoded JWT (`req.user.id`), not from the request body.
> 

---

### 4. Get All Issues

**Access:** Public

**Description:** Retrieve all issues with optional sorting and filtering

**Endpoint**

`GET /api/issues?sort=newest`

**Query Parameters (`let’s take a challenge`)**

| Param | Values | Default |
| --- | --- | --- |
| `sort` | `newest`, `oldest` | `newest` |
| `type` | `bug`, `feature_request` | (none) |
| `status` | `open`, `in_progress`, `resolved` | (none) |

**Success Response (200 OK)**

```json
{
  "success": true,
  "message": "Issues retrived successfully",
  "data": [
    {
      "id": 45,
      "title": "Database connection timeout under load",
      "description": "Pool exhausts after 50+ concurrent queries, causing 500 errors",
      "type": "bug",
      "status": "open",
      "reporter": {
        "id": 1,
        "name": "John Doe",
        "role": "contributor"
      },
      "created_at": "2026-01-20T10:30:00Z",
      "updated_at": "2026-01-20T14:45:00Z"
    }
  ]
}
```

> 💡 **Hint:** To include `reporter` details without JOINs, fetch issues first, then fetch reporter data for each issue in a separate query (or batch with `WHERE id IN (...)`).
> 

---

### 5. Get Single Issue

**Access:** Public

**Description:** Retrieve full details of a specific issue

**Endpoint**

`GET /api/issues/:id`

**Success Response (200 OK)**

```json
{
  "success": true,
  "message": "Issue retrived successfully",
  "data": {
    "id": 45,
    "title": "Database connection timeout under load",
    "description": "Pool exhausts after 50+ concurrent queries, causing 500 errors",
    "type": "bug",
    "status": "open",
    "reporter": {
      "id": 1,
      "name": "John Doe",
      "role": "contributor"
    },
    "created_at": "2026-01-20T10:30:00Z",
    "updated_at": "2026-01-20T14:45:00Z"
  }
}
```

---

### 6. Update Issue

**Access:** Maintainer (any issue) OR Contributor (own issue, only if status is `open`)

**Description:** Update issue title, description, or type

**Endpoint**

`PATCH /api/issues/:id`

**Headers**

```
Authorization: <JWT_TOKEN>
```

**Request Body**

```json
{
  "title": "Updated: Database pool exhaustion fix needed",
  "description": "Updated description with reproduction steps...",
  "type": "bug"
}
```

**Success Response (200 OK)**

```json
{
  "success": true,
  "message": "Issue updated successfully",
  "data": {
    "id": 45,
    "title": "Updated: Database pool exhaustion fix needed",
    "description": "Updated description with reproduction steps...",
    "type": "bug",
    "status": "in_progress",
    "reporter_id": 1,
    "created_at": "2026-01-20T10:30:00Z",
    "updated_at": "2026-01-20T14:45:00Z"
  }
}
```

---

### 7. Delete Issue

**Access:** Maintainer only

**Description:** Permanently remove an issue from the system

**Endpoint**

`DELETE /api/issues/:id`

**Headers**

```
Authorization: <JWT_TOKEN>
```

**Success Response (200 OK)**

```json
{
  "success": true,
  "message": "Issue deleted successfully"
}
```

---

## 🚨 Common Response Patterns

**Standard Success Response Structure**

```json
{
  "success": true,
  "message": "Operation description",
  "data": "Response data"
}
```

**Standard Error Response Structure**

```json
{
  "success": false,
  "message": "Error description",
  "errors": "Error details"
}
```

**HTTP Status Codes**

*(Tip: Use the [`http-status-codes`](https://www.npmjs.com/package/http-status-codes) package for consistent status code references)*

| Code | Reason Phrase | Usage |
| --- | --- | --- |
| `200` | OK | Successful GET, PATCH, PUT, DELETE |
| `201` | Created | Successful POST (resource created) |
| `204` | No Content | Successful DELETE with no response body |
| `400` | Bad Request | Validation errors, invalid input, duplicate resource |
| `401` | Unauthorized | Missing, expired, or invalid JWT token |
| `403` | Forbidden | Valid token but insufficient role/permissions |
| `404` | Not Found | Requested resource does not exist |
| `409` | Conflict | Business logic conflict (e.g., editing resolved issue) |
| `500` | Internal Server Error | Unexpected server or database error |


## Spec ambiguities — flagged, don't silently guess
The source README has a few underspecified corners. Pick a defensible interpretation, implement it consistently, and leave a one-line comment + commit note so it's easy to revisit:

1. **Who can set `status`?** The role table says maintainers "change issue workflow status independently," but the single `PATCH /api/issues/:id` endpoint's example body only shows `title`/`description`/`type`. Recommended: accept an optional `status` field in the same PATCH body, but only apply it when `req.user.role === 'maintainer'`; ignore (or 400) a `status` field sent by a contributor — pick one and note which.
2. **Typo in two success messages.** The spec's example responses literally read `"Issues retrived successfully"` and `"Issue retrived successfully"` (missing an 'e'). If this is graded against exact response strings, match the typo verbatim on those two endpoints; otherwise use the correct spelling. Worth a quick check with whoever's grading before committing to one.
3. **"Query Parameters (`let's take a challenge`)"** — read as: the sort/filter logic is intentionally left for you to design well, not a literal extra requirement. Implement `sort`/`type`/`status` as documented; adding `page`/`limit` on top is a reasonable bit of initiative, not required.

## Commands the agent should set up
`npm run dev` (watch mode), `npm run build`, `npm start`, `npm run migrate` (runs `.sql` files in `db/migrations` in order), `npm run lint`.

## Non-goals
No frontend in this repo. No ORM. No test framework unless explicitly requested — if added, prefer Jest + Supertest, isolated to `__tests__/`.
