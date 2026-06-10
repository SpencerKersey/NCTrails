# Backend Overview

This folder homes the Postgres/PostGIS-backed API and tile service that powers the VersaTiles project explorer. The tables are organized around three primary concerns:

1. **Projects** – real-world initiatives such as corridor widenings or new greenway segments. A project can own multiple map segments and carries metadata used for filtering in the UI.
2. **Segments** – individual `LineString` geometries tied to a project. These are the features that the map will publish as vector tiles.
3. **Users** – basic authentication/authorization layer so admins can review submissions while regular contributors can propose new projects.

## Stack

- PostgreSQL 15+ with PostGIS, CITEXT, pgcrypto.
- Node 18+ running the lightweight Express server in `src/server.js`.
- Vector tiles are generated on-the-fly via `ST_AsMVT` SQL, so no additional tiling service is required.

### Running the server

```bash
cd backend
cp .env.example .env         # edit DATABASE_URL if needed
npm install
npm run dev                  # restarts automatically with nodemon
```

Endpoints:

- `GET /healthz` – simple status check.
- `GET /api/projects` – list of projects with metadata (as stored in Postgres).
- `GET /tiles/projects/{z}/{x}/{y}.pbf?types=greenways&statuses=planning,underConstruction` – Mapbox Vector Tile containing every segment intersecting the tile envelope. Each feature includes its parent project’s metadata so MapLibre filters can run client-side.

## Schema Files

- `schema.sql` – creates enums, tables, constraints, and triggers for automatic `updated_at` maintenance.

Run the schema with:

```bash
psql -d your_database -f backend/schema.sql
```

## Next Steps

1. Implement migrations (e.g., using Sqitch, Prisma, or Knex) to keep schema changes versioned.
2. Flesh out authentication + submission review endpoints so the UI can pull real data.
3. Add caching (Redis/CDN) in front of `/tiles/...` if tile traffic grows.

Feel free to move or expand this folder once the backend stack location is finalized. The SQL and Express code here should stay portable. 
