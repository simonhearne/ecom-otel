'use strict';

const express = require('express');
const { trace, SpanStatusCode } = require('@opentelemetry/api');
const db = require('../db');

const router = express.Router();

router.post('/', (req, res) => {
  const { product_id, quantity = 1 } = req.body;
  const span = trace.getActiveSpan();

  if (!product_id) {
    return res.status(400).json({ error: 'product_id is required' });
  }

  const pid = parseInt(product_id, 10);
  const qty = parseInt(quantity, 10);

  if (isNaN(pid) || pid < 1) {
    return res.status(400).json({ error: 'product_id must be a positive integer' });
  }
  if (isNaN(qty) || qty < 1 || qty > 100) {
    return res.status(400).json({ error: 'quantity must be between 1 and 100' });
  }

  span?.setAttributes({ 'product.id': pid, 'order.quantity': qty });

  try {
    const order = db.createOrder(pid, qty);
    span?.setAttribute('order.id', order.id);
    res.status(201).json(order);
  } catch (err) {
    span?.recordException(err);
    span?.setStatus({ code: SpanStatusCode.ERROR, message: err.message });

    const status = err.message.includes('not found') ? 404
      : err.message.includes('stock') ? 409
      : 500;
    res.status(status).json({ error: err.message });
  }
});

router.get('/', (req, res) => {
  const orders = db.getOrders();
  trace.getActiveSpan()?.setAttribute('orders.count', orders.length);
  res.json(orders);
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid order id' });

  const order = db.getOrderById(id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  res.json(order);
});

module.exports = router;
