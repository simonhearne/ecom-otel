'use strict';

const { DatabaseSync } = require('node:sqlite');
const { trace, metrics, SpanStatusCode } = require('@opentelemetry/api');
const path = require('path');

const tracer = trace.getTracer('ecommerce.db', '1.0.0');
const meter = metrics.getMeter('ecommerce', '1.0.0');

// Custom metrics
const ordersCounter = meter.createCounter('ecommerce.orders.created', {
  description: 'Total number of orders placed',
});
const revenueCounter = meter.createCounter('ecommerce.revenue', {
  description: 'Total revenue in USD',
  unit: 'USD',
});
const stockGauge = meter.createObservableGauge('ecommerce.stock.level', {
  description: 'Current stock level per product',
});

// ─── Database setup ───────────────────────────────────────────────────────────

const db = new DatabaseSync(path.join(__dirname, 'ecommerce.db'));
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    description TEXT,
    price       REAL    NOT NULL,
    stock       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  INTEGER NOT NULL,
    quantity    INTEGER NOT NULL,
    total_price REAL    NOT NULL,
    status      TEXT    NOT NULL DEFAULT 'confirmed',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id)
  );
`);

// Seed products on first run
const { c } = db.prepare('SELECT COUNT(*) as c FROM products').get();
if (c === 0) {
  const insert = db.prepare(
    'INSERT INTO products (name, description, price, stock) VALUES (?, ?, ?, ?)'
  );
  db.exec('BEGIN');
  try {
    [
      ['Wireless Headphones', 'Hi-fi audio, 30 hr battery, noise cancelling', 79.99, 50],
      ['Mechanical Keyboard', 'Tactile switches, per-key RGB, aluminium frame', 129.99, 30],
      ['USB-C Hub 7-in-1', '4K HDMI, 100 W PD, SD card, 3× USB-A', 49.99, 75],
      ['Webcam 4K', 'Ultra-HD autofocus, dual stereo mics, privacy shutter', 89.99, 20],
      ['Laptop Stand', 'Adjustable aluminium stand, foldable', 39.99, 100],
      ['Mouse Pad XL', 'Extended gaming surface, non-slip rubber base', 24.99, 60],
    ].forEach(([name, description, price, stock]) =>
      insert.run(name, description, price, stock)
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  console.log('[db] Seeded 6 products');
}

// Wire up the observable gauge — re-reads stock on each collection cycle
stockGauge.addCallback((result) => {
  const products = db.prepare('SELECT name, stock FROM products').all();
  for (const { name, stock } of products) {
    result.observe(stock, { 'product.name': name });
  }
});

// ─── Span helper ─────────────────────────────────────────────────────────────

const BASE_ATTRS = { 'db.system': 'sqlite', 'db.name': 'ecommerce.db' };

function withSpan(spanName, extraAttrs, fn) {
  return tracer.startActiveSpan(spanName, (span) => {
    try {
      span.setAttributes({ ...BASE_ATTRS, ...extraAttrs });
      const result = fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      throw err;
    } finally {
      span.end();
    }
  });
}

// ─── Data access ─────────────────────────────────────────────────────────────

module.exports = {
  getProducts() {
    return withSpan('db.products.findAll', {
      'db.operation': 'SELECT',
      'db.sql.table': 'products',
    }, () =>
      db.prepare('SELECT * FROM products ORDER BY name').all()
    );
  },

  getProductById(id) {
    return withSpan('db.products.findById', {
      'db.operation': 'SELECT',
      'db.sql.table': 'products',
      'product.id': id,
    }, () =>
      db.prepare('SELECT * FROM products WHERE id = ?').get(id)
    );
  },

  createOrder(productId, quantity) {
    return withSpan('db.orders.create', {
      'db.operation': 'INSERT',
      'db.sql.table': 'orders',
      'product.id': productId,
      'order.quantity': quantity,
    }, (span) => {
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) throw new Error(`Product ${productId} not found`);
      if (product.stock < quantity) {
        throw new Error(`Insufficient stock — ${product.stock} unit(s) available`);
      }

      const totalPrice = Math.round(product.price * quantity * 100) / 100;

      db.exec('BEGIN');
      let order;
      try {
        const { lastInsertRowid } = db.prepare(`
          INSERT INTO orders (product_id, quantity, total_price, status)
          VALUES (?, ?, ?, 'confirmed')
        `).run(productId, quantity, totalPrice);

        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?')
          .run(quantity, productId);

        order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(lastInsertRowid));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      span.setAttributes({
        'order.id': order.id,
        'order.total_price': totalPrice,
        'product.name': product.name,
      });

      // Record custom metrics
      ordersCounter.add(1, { 'product.name': product.name });
      revenueCounter.add(totalPrice, { 'product.name': product.name });

      return order;
    });
  },

  getOrders() {
    return withSpan('db.orders.findAll', {
      'db.operation': 'SELECT',
      'db.sql.table': 'orders',
    }, () =>
      db.prepare(`
        SELECT o.*, p.name AS product_name, p.price AS unit_price
        FROM orders o
        JOIN products p ON o.product_id = p.id
        ORDER BY o.created_at DESC
        LIMIT 50
      `).all()
    );
  },

  getOrderById(id) {
    return withSpan('db.orders.findById', {
      'db.operation': 'SELECT',
      'db.sql.table': 'orders',
      'order.id': id,
    }, () =>
      db.prepare(`
        SELECT o.*, p.name AS product_name, p.price AS unit_price
        FROM orders o
        JOIN products p ON o.product_id = p.id
        WHERE o.id = ?
      `).get(id)
    );
  },
};
