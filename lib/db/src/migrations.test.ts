import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";

let database: PGlite | undefined;

afterEach(async () => {
  await database?.close();
  database = undefined;
});

describe("HRAS review migration", () => {
  it("upgrades a populated legacy booking schema without changing its records", async () => {
    database = new PGlite();
    await database.exec(`
      CREATE TABLE bookings (
        id SERIAL PRIMARY KEY,
        total_amount NUMERIC(10, 2) NOT NULL,
        status TEXT NOT NULL
      );
      CREATE TABLE attendees (
        id SERIAL PRIMARY KEY,
        booking_id INTEGER NOT NULL REFERENCES bookings(id),
        work_email TEXT NOT NULL
      );
      INSERT INTO bookings (total_amount, status) VALUES (1250.00, 'invoiced');
      INSERT INTO attendees (booking_id, work_email) VALUES (1, 'synthetic@example.invalid');
    `);

    const migration = await readFile(
      new URL("../migrations/20261128_001_hras_review_recovery_sponsors_scanner.sql", import.meta.url),
      "utf8",
    );
    await database.exec(migration);
    await database.exec(migration);

    const bookings = await database.query<{ id: number; total_amount: string; event_key: string }>(
      "SELECT id, total_amount, event_key FROM bookings",
    );
    const attendees = await database.query<{ work_email: string }>(
      "SELECT work_email FROM attendees",
    );
    const tableCount = await database.query<{ count: number }>(
      "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'hras_%'",
    );

    expect(bookings.rows).toEqual([{ id: 1, total_amount: "1250.00", event_key: "hras-2026" }]);
    expect(attendees.rows).toEqual([{ work_email: "synthetic@example.invalid" }]);
    expect(tableCount.rows[0]?.count).toBeGreaterThanOrEqual(18);

    await database.exec(`
      INSERT INTO hras_payment_attempts
        (booking_id, event_key, operation, idempotency_key, request_hash)
      VALUES (1, 'hras-2026', 'retry', 'same-attempt', 'same-request');
    `);
    await expect(
      database.exec(`
        INSERT INTO hras_payment_attempts
          (booking_id, event_key, operation, idempotency_key, request_hash)
        VALUES (1, 'hras-2026', 'retry', 'same-attempt', 'same-request');
      `),
    ).rejects.toThrow();
  });
});
