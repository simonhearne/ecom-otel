# Ecommerce Demo

A minimal Node.js e-commerce app instrumented end-to-end with [OpenTelemetry](https://opentelemetry.io/), exporting traces and metrics to [Elastic Cloud Serverless](https://www.elastic.co/cloud/serverless).

## What it does

- Browse a product catalogue and place orders via a browser UI
- Every interaction — page load, API call, database query — produces an OTel trace
- Browser traces include a `traceparent` header so frontend and backend spans are correlated into a single end-to-end trace
- Custom metrics track orders placed, revenue, and live stock levels

## Stack

| Layer | Technology |
|-------|-----------|
| Server | Node.js 22+ · Express |
| Database | SQLite via built-in `node:sqlite` |
| Browser bundle | esbuild |
| Observability | OpenTelemetry → Elastic Cloud APM |

## Architecture

```
Browser
  │  otel-web.js (auto-instrumentation: document-load, fetch, XHR)
  │  traceparent header ──────────────────────────────────────┐
  │                                                           │
  ├── GET /api/products                                       │
  ├── GET /api/orders                                         │
  └── POST /api/orders                                        │
                                                              ▼
Express server (tracing.js: auto-instrumentation: http, express, sqlite)
  ├── POST /v1/traces  ← OTLP proxy (forwards browser traces, avoids CORS)
  ├── GET  /api/products  →  db.getProducts()
  ├── GET  /api/orders    →  db.getOrders()
  └── POST /api/orders   →  db.createOrder()
                                    │
                                    ▼
                          Elastic Cloud OTLP endpoint
                          (traces + metrics)
```

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.sample .env
```

Edit `.env` and fill in your Elastic Cloud OTLP endpoint and API key:

```
OTEL_ENDPOINT=https://your-cluster.ingest.region.aws.elastic.cloud:443
OTEL_API_KEY=ApiKey your-base64-api-key-here
```

To get these values in Elastic Cloud Serverless: **Observability → Add data → OpenTelemetry**.

### 3. Run

```bash
npm start
```

This builds the browser bundle and starts the server. Open [http://localhost:3000](http://localhost:3000).

## Project structure

```
├── server.js          # Express app + OTLP proxy route
├── tracing.js         # OTel Node SDK setup (loaded via --require)
├── db.js              # SQLite data access, wrapped in OTel spans
├── routes/
│   ├── products.js    # GET /api/products, GET /api/products/:id
│   └── orders.js      # POST /api/orders, GET /api/orders, GET /api/orders/:id
├── src/
│   └── otel-web.js    # Browser OTel setup (bundled by esbuild → public/otel-web.js)
├── public/
│   └── index.html     # Single-page UI
├── .env               # Secrets — gitignored
└── .env.sample        # Template for .env
```

## OTel instrumentation summary

### Server (`tracing.js`)
- **Auto-instrumented:** HTTP, Express, SQLite via `@opentelemetry/auto-instrumentations-node`
- **Custom spans:** every `db.js` function is wrapped in a named span with semantic DB attributes
- **Custom metrics:** `ecommerce.orders.created` (counter), `ecommerce.revenue` (counter), `ecommerce.stock.level` (observable gauge)
- **Exporter:** OTLP/HTTP → Elastic Cloud, metrics flushed every 15 s

### Browser (`src/otel-web.js`)
- **Auto-instrumented:** document load, all `fetch()` calls, XHR via `@opentelemetry/auto-instrumentations-web`
- **Propagation:** `W3CTraceContextPropagator` injects `traceparent` into every outgoing request, correlating browser spans with server spans
- **Exporter:** OTLP/HTTP → `POST /v1/traces` on the local server (proxied to Elastic to avoid CORS)

## Scripts

| Command | Description |
|---------|-------------|
| `npm start` | Build browser bundle + start server |
| `npm run build` | Build browser bundle only (`public/otel-web.js`) |
