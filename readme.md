# Roomboy API

## Project Overview
The backend API for the Roomboy application, designed to manage property and room data. It serves as the unified data source and validation engine for the Admin Panel.

## Tech Stack
- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB (via Mongoose)
- **Validation**: Zod
- **Language**: TypeScript

## Core Concepts

### Dynamic Field Definitions
The system does not strictly hardcode property attributes definition in the Mongoose schema. Instead, attributes are validated against a "Field Definition" collection at runtime. This allows admins to define new fields (e.g., "Has Pool") without backend code changes.

### Validation Flow (Important)
1. **Fetch**: `FieldDefinitions` for the entity (e.g., 'property').
2. **Validate**: Loop through incoming data and check against defined rules (required, dataType, min/max, options).
3. **Reject/Sanitize**: Invalid fields are rejected; only defined attributes are persisted.
4. **Storage**: stored in a flexible `attributes` field or mixed schema structure.

## Running Locally

### Prerequisites
- Node.js (v18+)
- MongoDB instance (Local or Atlas)

### Installation
1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure Environment:
   ```bash
   cp .env.example .env
   ```
   Fill in at least `MONGODB_URI`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (two different
   random strings of 32+ characters). To create the first admin, also set `ADMIN_SEED_EMAIL` and
   `ADMIN_SEED_PASSWORD` (12+ characters); remove the password after the first start.
   The server validates the configuration at startup and lists anything missing.

3. Start Development Server:
   ```bash
   npm run dev
   ```
   The API runs at `http://localhost:5000` (`GET /health` reports database connectivity).

### Checks
```bash
npm run typecheck   # src + tests
npm run lint
npm test            # unit + HTTP tests; no MongoDB required
npm run build
```

## Deploying (production)
- Set `NODE_ENV=production` (automatic on Render), `MONGODB_URI`, both JWT secrets, and
  `ADMIN_URL` / `FRONTEND_URL` with the public `https://` origins of the admin and public sites.
  The server refuses to start without them, and rejects `localhost` / plain `http` origins.
- `TRUST_PROXY` = number of reverse proxies in front of the API (Render: 1, the default there).
  Leave it `false` when the API is reached directly.
- On startup the API assigns missing property slugs, then creates all MongoDB indexes and
  exits with an error if one cannot be created (usually duplicate slugs/emails in existing data).
  List them with `npm run db:duplicates` (or `node dist/scripts/db-duplicates.js` after a build);
  after a backup, `-- --apply` renames duplicate location/property slugs (oldest keeps its slug).
- Every refresh token can be used once. Replaying a used one (after a 30 s grace period for
  parallel tabs) ends that login. Logout and password changes end all logins of the account.
- Sign-in attempts are limited to 10 failures per email and 30 attempts per IP per 15 minutes.
  Counters live in Redis (`REDIS_URL`, required in production) and are shared by all instances;
  each request is one atomic Lua script (INCR + expiry). If Redis is unreachable, sign-in returns
  503 (fail closed) while refresh/logout keep working (fail open). A single-instance deployment
  may opt into per-process counters with `RATE_LIMIT_STORE=memory`.

## Image uploads (Cloudinary)
- Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (required in production).
  The secret never leaves the API; delete the old unsigned upload preset in the Cloudinary console.
- `POST /api/v1/admin/uploads/signature` (admins only) signs one upload: a fixed public id in
  `CLOUDINARY_UPLOAD_FOLDER`, formats jpg/png/webp, `overwrite=false`. The dashboard uploads the file
  directly to Cloudinary, then `POST /api/v1/admin/uploads/:id/confirm` checks what Cloudinary stored
  (format, ≤ 5 MB, ≤ 8000 px, id, delivery URL) and deletes anything invalid.
- New property images must be confirmed uploads; images a property already has (including older
  ones from the unsigned preset) are kept as they are and are never deleted by the API.
- Removing an image from a property marks it orphaned once no property (including soft-deleted
  ones) uses it. A background job deletes orphaned images after 10 minutes, unused signatures after
  ~1 hour and confirmed-but-unsaved uploads after 24 hours, re-checking references first. Failed
  Cloudinary deletions are retried with backoff; database records are removed only after Cloudinary
  confirmed the deletion.

## Folder Structure
```
api/
├── src/
│   ├── controllers/  # Request Handlers
│   ├── models/       # Mongoose Models (Base & Dynamic Schemas)
│   ├── routes/       # Express Routes
│   ├── services/     # Business Logic & Dynamic Validation Service
│   ├── validations/  # Zod request schemas
│   └── utils/        # Helpers
├── tests/            # node:test suites (run with tsx)
└── package.json
```
