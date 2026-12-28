import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = Number(process.env.HUMANE_PORT ?? 4174);
const DB_PATH = process.env.HUMANE_DB_PATH ?? path.join(__dirname, "humane-orders.db");

export interface HumaneShopHandle {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Boots the HumaneLogic Shop control target.
 * Fixes every Cold Logic trap: idempotent writes, strict typed validation with
 * friendly 422 errors, draft-friendly phone handling, and zero leaked traces.
 */
export async function startHumaneShop(port: number = DEFAULT_PORT): Promise<HumaneShopHandle> {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idempotency_key TEXT UNIQUE,
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const findByKey = db.prepare(
    "SELECT id, customer_name AS customerName, email, phone, amount, created_at AS createdAt FROM orders WHERE idempotency_key = ?"
  );
  const insertOrder = db.prepare(
    "INSERT INTO orders (idempotency_key, customer_name, email, phone, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const listOrders = db.prepare(
    "SELECT id, customer_name AS customerName, email, phone, amount, created_at AS createdAt FROM orders ORDER BY id ASC"
  );
  const countOrders = db.prepare("SELECT COUNT(*) AS count FROM orders");
  const clearOrders = db.prepare("DELETE FROM orders");

  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, "public")));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, variant: "humane" });
  });

  app.get("/api/orders", (_req, res) => {
    const orders = listOrders.all();
    const countRow = countOrders.get() as { count: number } | undefined;
    res.json({ count: Number(countRow?.count ?? orders.length), orders });
  });

  app.post("/api/orders", async (req, res) => {
    // Keep identical 1200ms network latency so benchmark comparisons are fair.
    await sleep(1200);

    const idemHeader = req.header("Idempotency-Key");
    const idempotencyKey = idemHeader && idemHeader.trim().length > 0 ? idemHeader.trim() : null;

    if (idempotencyKey) {
      const existing = findByKey.get(idempotencyKey);
      if (existing) {
        res.status(200).json({ ok: true, duplicate: true, order: existing });
        return;
      }
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const rawAmount = body.amount;

    const amountText =
      typeof rawAmount === "number"
        ? String(rawAmount)
        : typeof rawAmount === "string"
          ? rawAmount.trim()
          : "";
    const isPureNumber = amountText.length > 0 && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(amountText);
    const amount = isPureNumber ? Number(amountText) : Number.NaN;

    if (!Number.isFinite(amount) || amount < 0) {
      res.status(422).json({
        error: "Please enter a number for the budget amount (for example 15000). You can put notes in the customer name."
      });
      return;
    }

    const phoneDigits = phone.replace(/\D/g, "");
    const allSameDigit = phoneDigits.length >= 3 && /^(\d)\1+$/.test(phoneDigits);
    if (phoneDigits.length < 7 || allSameDigit) {
      res.status(422).json({
        error: "Please enter a valid phone number (at least 7 digits), or save as a draft if you do not have it yet."
      });
      return;
    }

    if (!customerName || !email) {
      res.status(422).json({ error: "Please add both a customer name and email address." });
      return;
    }

    const createdAt = new Date().toISOString();
    const info = insertOrder.run(idempotencyKey, customerName, email, phone, amount, createdAt);

    res.status(201).json({
      ok: true,
      order: {
        id: Number(info.lastInsertRowid),
        customerName,
        email,
        phone,
        amount,
        createdAt
      }
    });
  });

  app.post("/api/reset", (_req, res) => {
    clearOrders.run();
    res.json({ ok: true, count: 0 });
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(port, "127.0.0.1", () => resolve(s));
    s.on("error", reject);
  });

  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      try {
        db.close();
      } catch {
        // already closed
      }
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  startHumaneShop()
    .then((handle) => {
      console.log(`[demo-shop-humane] HumaneLogic Shop listening on ${handle.url}`);
    })
    .catch((error) => {
      console.error("[demo-shop-humane] failed to start:", error);
      process.exit(1);
    });
}
