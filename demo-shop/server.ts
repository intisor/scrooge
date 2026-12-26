import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = Number(process.env.DEMO_PORT ?? 4173);
const DB_PATH = process.env.DEMO_DB_PATH ?? path.join(__dirname, "orders.db");

const RAW_AMOUNT_ERROR =
  "InternalServerError: SQLITE_MISMATCH expected REAL for amount, got string at OrderController.create (server.ts:42)";

export interface DemoShopHandle {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Boots the ColdLogic Shop demo target.
 * Deliberate Cold Logic traps live in the routes and in public/index.html.
 */
export async function startDemoShop(port: number = DEFAULT_PORT): Promise<DemoShopHandle> {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const insertOrder = db.prepare(
    "INSERT INTO orders (customer_name, email, phone, amount, created_at) VALUES (?, ?, ?, ?, ?)"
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
    res.json({ ok: true });
  });

  app.get("/api/orders", (_req, res) => {
    const orders = listOrders.all();
    const countRow = countOrders.get() as { count: number } | undefined;
    res.json({ count: Number(countRow?.count ?? orders.length), orders });
  });

  app.post("/api/orders", async (req, res) => {
    // Deliberate trap: realistic slow backend with NO idempotency key.
    await sleep(1200);

    const body = (req.body ?? {}) as Record<string, unknown>;
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const rawAmount = body.amount;

    const amountText = typeof rawAmount === "number" ? String(rawAmount) : typeof rawAmount === "string" ? rawAmount.trim() : "";
    const isPureNumber = amountText.length > 0 && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(amountText);
    const amount = isPureNumber ? Number(amountText) : Number.NaN;

    if (!Number.isFinite(amount)) {
      // Deliberate trap: raw 500 leak with internal details.
      res.status(500).type("text/plain").send(RAW_AMOUNT_ERROR);
      return;
    }

    if (!customerName || !email || !phone) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }

    const createdAt = new Date().toISOString();
    const info = insertOrder.run(customerName, email, phone, amount, createdAt);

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
  startDemoShop()
    .then((handle) => {
      console.log(`[demo-shop] ColdLogic Shop listening on ${handle.url}`);
    })
    .catch((error) => {
      console.error("[demo-shop] failed to start:", error);
      process.exit(1);
    });
}
