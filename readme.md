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
