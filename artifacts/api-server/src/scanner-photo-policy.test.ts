import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import app from "./app";

vi.mock("./routes", async () => ({ default: (await import("express")).Router() }));

it("allows the browser to open local badge photos through the served image policy", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/robots.txt`);
    await response.text();
    expect(response.status).toBe(200);
    const directives = response.headers.get("content-security-policy")?.split(";") ?? [];
    const images = directives.find((directive) => directive.trim().startsWith("img-src "));
    expect(images?.trim().split(/\s+/)).toContain("blob:");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
