import { WebTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-web';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getWebAutoInstrumentations } from '@opentelemetry/auto-instrumentations-web';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { Resource } from '@opentelemetry/resources';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

const provider = new WebTracerProvider({
  resource: new Resource({
    'service.name': 'ecommerce-demo-frontend',
    'service.version': '1.0.0',
    'deployment.environment': 'demo',
  }),
});

provider.addSpanProcessor(
  new SimpleSpanProcessor(new OTLPTraceExporter({ url: `${window.location.origin}/v1/traces` }))
);

provider.register({
  propagator: new W3CTraceContextPropagator(),
});

registerInstrumentations({
  instrumentations: [
    getWebAutoInstrumentations({
      // Prevent recursive spans when the exporter posts to /v1/traces
      '@opentelemetry/instrumentation-fetch': {
        ignoreUrls: [/\/v1\/traces/],
      },
    }),
  ],
});
