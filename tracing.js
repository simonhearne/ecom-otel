'use strict';

// Must be required before any other modules.
// Load with: node --require ./tracing.js server.js

require('dotenv').config();

const { NodeSDK } = require('@opentelemetry/sdk-node');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
const { Resource } = require('@opentelemetry/resources');

const OTEL_ENDPOINT = process.env.OTEL_ENDPOINT;
const OTEL_HEADERS = {
  Authorization: process.env.OTEL_API_KEY,
};

const traceExporter = new OTLPTraceExporter({
  url: `${OTEL_ENDPOINT}/v1/traces`,
  headers: OTEL_HEADERS,
});

const metricExporter = new OTLPMetricExporter({
  url: `${OTEL_ENDPOINT}/v1/metrics`,
  headers: OTEL_HEADERS,
});

const sdk = new NodeSDK({
  resource: new Resource({
    'service.name': 'ecommerce-demo',
    'service.version': '1.0.0',
    'deployment.environment': 'demo',
  }),

  traceExporter,

  metricReader: new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 15_000,
  }),

  instrumentations: [
    getNodeAutoInstrumentations({
      // fs instrumentation is very noisy for a demo
      '@opentelemetry/instrumentation-fs': { enabled: false },
    }),
  ],
});

sdk.start();

console.log('[otel] SDK started — exporting to', OTEL_ENDPOINT);

process.on('SIGTERM', () => {
  sdk.shutdown()
    .then(() => console.log('[otel] SDK shut down cleanly'))
    .catch((err) => console.error('[otel] Error shutting down SDK', err))
    .finally(() => process.exit(0));
});

// Also handle Ctrl-C in dev
process.on('SIGINT', () => {
  sdk.shutdown()
    .finally(() => process.exit(0));
});
