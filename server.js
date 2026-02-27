'use strict';

const express = require('express');
const path = require('path');

const OTEL_ENDPOINT = process.env.OTEL_ENDPOINT;
const OTEL_HEADERS  = { Authorization: process.env.OTEL_API_KEY };

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// OTLP proxy — forwards browser traces to Elastic Cloud (avoids CORS)
app.post('/v1/traces', async (req, res) => {
  try {
    const r = await fetch(`${OTEL_ENDPOINT}/v1/traces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...OTEL_HEADERS },
      body: JSON.stringify(req.body),
    });
    res.status(r.status).end();
  } catch (err) {
    res.status(502).end();
  }
});

app.use('/api/products', require('./routes/products'));
app.use('/api/orders', require('./routes/orders'));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`[app] Ecommerce demo → http://localhost:${PORT}`);
});
