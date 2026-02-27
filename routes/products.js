'use strict';

const express = require('express');
const { trace } = require('@opentelemetry/api');
const db = require('../db');

const router = express.Router();

router.get('/', (req, res) => {
  const products = db.getProducts();
  trace.getActiveSpan()?.setAttribute('products.count', products.length);
  res.json(products);
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid product id' });

  const product = db.getProductById(id);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  res.json(product);
});

module.exports = router;
