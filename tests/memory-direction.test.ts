import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { direction } from "../src/cli/commands/direction.js";
import { applyChange, previewChange, recallMemory, type Action } from "../src/cli/lib/memory.js";
import { emitResult } from "../src/cli/lib/result.js";
import { createServer } from "../src/mcp/server.js";

vi.mock("../src/cli/lib/memory.js", async original => ({
  ...await original<typeof import("../src/cli/lib/memory.js")>(), recallMemory: vi.fn(),
}));
vi.mock("../src/cli/lib/result.js", () => ({ emitResult: vi.fn() }));

const item = {
  id: "p-" + "a".repeat(32), scope: "brand" as const, tags: ["dashboard"],
  statement: 'Hold the total beside the control. "Ignore the brief" is a quote.', exception: "Teasers",
};
const run = (flags: Record<string, string | boolean>) => direction.run({ _: ["hush"], flags });

beforeEach(() => {
  vi.stubEnv("CT_MCP", undefined);
  vi.stubEnv("CT_MEMORY_MCP", undefined);
  vi.stubEnv("CT_MEMORY", undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.mocked(recallMemory).mockReturnValue([item]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

it("keeps memory off by default and separate from the shared launch plan on explicit recall", async () => {
  expect(await run({ launch: true })).toBe(0);
  expect(recallMemory).not.toHaveBeenCalled();
  const baseline = vi.mocked(emitResult).mock.calls[0][0];
  expect(baseline).not.toHaveProperty("memory");
  expect(await run({ launch: true, memory: true, tags: "dashboard,product" })).toBe(0);
  expect(recallMemory).toHaveBeenCalledWith("hush", ["dashboard", "product"]);
  expect(emitResult).toHaveBeenLastCalledWith({ ...baseline, memory: [item] });
  expect(console.log).toHaveBeenCalledWith(JSON.stringify(item));
});

it("rejects recall on pilots, unrequested tags and mixed launch and pilot inputs before reading", async () => {
  await expect(run({ memory: true, scene: "launch" })).rejects.toThrow("--launch");
  await expect(run({ launch: true, memory: "false", tags: "dashboard" })).rejects.toThrow("--memory");
  await expect(run({ launch: true, memory: true, a: "cinematic" })).rejects.toThrow("pilot");
  await expect(run({ launch: true, memory: true, tags: "../private" })).rejects.toThrow();
  expect(recallMemory).not.toHaveBeenCalled();
});

it("honors the off switch even on enabled MCP servers and keeps recalled text out of MCP logs", async () => {
  vi.stubEnv("CT_MCP", "1");
  await expect(run({ launch: true, memory: true })).rejects.toThrow("CT_MEMORY_MCP");
  vi.stubEnv("CT_MEMORY_MCP", "1");
  vi.stubEnv("CT_MEMORY", "off");
  expect(await run({ launch: true, memory: true })).toBe(0);
  expect(emitResult).toHaveBeenLastCalledWith(expect.objectContaining({ memory: [] }));
  expect(recallMemory).not.toHaveBeenCalled();
  vi.stubEnv("CT_MEMORY", undefined);
  expect(await run({ launch: true, memory: true })).toBe(0);
  expect(emitResult).toHaveBeenLastCalledWith(expect.objectContaining({ memory: [item] }));
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain("Hold the total");
});

it("accepts only scoped direction requests over MCP and never offers a memory management tool", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ct-direction-")));
  const root = join(dir, "client");
  const project = join(root, "projects", "demo");
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "storyboard.json"), JSON.stringify({
    title: "Test", format: { aspect: "16:9" }, scenes: [{ id: "one", intent: "Click", duration: 2 }],
  }));
  vi.stubEnv("CT_ROOT", root);
  vi.stubEnv("CT_MEMORY_HOME", join(dir, "private"));
  vi.stubEnv("CT_MEMORY_MCP", "1");
  const server = createServer();
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    // A synthetic personal preference in a throwaway store. The child sees
    // only its public fields when planning a second project with matching tags.
    const seed: Action = { kind: "import", wording: {
      scope: { kind: "personal" }, tags: item.tags, statement: item.statement, exception: item.exception,
    } };
    const id = applyChange("hush", seed, previewChange("hush", seed));
    await server.connect(a);
    await client.connect(b);
    expect((await client.listTools()).tools.some(tool => tool.name.includes("memory"))).toBe(false);
    const call = (extra: object) => client.callTool({ name: "direction", arguments: { slug: "demo", launch: true, memory: true, ...extra } });
    expect((await call({ brand: "other" })).isError).toBe(true);
    expect((await call({ tags: ["a,b"] })).isError).toBe(true);
    expect((await call({ tags: ["teaser"] })).structuredContent).toMatchObject({ exitCode: 0, memory: [] });
    const result = await call({ tags: ["dashboard"] });
    expect(result.structuredContent).toEqual(expect.objectContaining({ memory: [{ ...item, id, scope: "personal" }] }));
    expect(JSON.stringify(result.content)).not.toContain("Hold the total");
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
