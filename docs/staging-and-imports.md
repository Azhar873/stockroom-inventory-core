# Staging and background CSV imports

## Local setup

The API starts the BullMQ consumer when `REDIS_URL` is configured, so the existing local Redis service in `docker-compose.yml` is sufficient.

1. Start PostgreSQL and Redis from the repository root with `docker compose up -d`.
2. Set `DATABASE_URL=postgresql://stockroom:stockroom_dev@localhost:5432/stockroom_db`, `REDIS_URL=redis://localhost:6379`, and a private `JWT_SECRET` in `api/.env`.
3. From `api`, run `npm run prisma:migrate:deploy`, then `npm run dev`.
4. From `web`, run `npm run dev` and open `http://localhost:5173`.

The import screen accepts CSV files with required `sku,name,unit` columns and optional `description,barcode,category` columns. Categories must already exist. The example file is [item-import-template.csv](./item-import-template.csv). Files are limited to 1 MB and 2,000 data rows.

Imports are queued in BullMQ and processed outside the HTTP request. Each row is reported as loaded, corrected (whitespace normalized), or skipped with a reason. The report is stored in PostgreSQL. Identical CSV content uploaded again by the same company returns the saved report; it does not create duplicate inventory items. Redis and PostgreSQL must both be available for imports.

## Render staging

The repository-root `render.yaml` Blueprint defines a static frontend, API, PostgreSQL database, and private Redis Key Value service. The API's `/api/health` endpoint is configured as the Render health check. The API starts the queue consumer alongside the HTTP server.

1. Push this repository to GitHub.
2. In Render, choose **New + → Blueprint**, connect the repository, and apply `render.yaml`.
3. Wait for the API, frontend, PostgreSQL and Redis services to finish deploying.
4. Verify `https://stockroom-api.onrender.com/api/health` returns JSON with `"success": true`.
5. Open `https://stockroom-web.onrender.com`, register an organisation, then sign in and confirm the database status is connected.

The Blueprint uses Render's free Postgres plan where available; free databases may have storage or lifetime limits. Do not use real customer data on a temporary staging database. Render service names determine the default `onrender.com` hostnames; if you rename either web service, update `WEB_ORIGIN` and `VITE_API_URL` in the Blueprint before deploying.
