/**
 * The MCP server end to end over stdio, exactly as a client runs it:
 * `node bin/ct.mjs mcp` with CT_ROOT pointing at a throwaway repo.
 * Browser-backed tools (images, check, render) run with CT_SLOW=1.
 */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PKG_ROOT } from "../src/paths.js";

const slow = process.env.CT_SLOW === "1";

type Content = Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
interface Result {
  content: Content;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

let repo: string;
let client: Client;
let serverStderr = "";

async function call(name: string, args: Record<string, unknown> = {}): Promise<Result> {
  return (await client.callTool({ name, arguments: args }, { timeout: 600_000 })) as unknown as Result;
}

let libraryHome: string;
beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), "ct-mcp-test-"));
  libraryHome = mkdtempSync(join(tmpdir(), "ct-mcp-library-"));
  writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "mcp-test", private: true }));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(PKG_ROOT, "bin", "ct.mjs"), "mcp"],
    env: { ...process.env, CT_ROOT: repo, CT_LIBRARY_HOME: libraryHome, CT_LIBRARY: "on" } as Record<string, string>,
    stderr: "pipe",
  });
  transport.stderr?.on("data", (d: Buffer) => (serverStderr += d.toString()));
  client = new Client({ name: "continuity-tests", version: "0" });
  await client.connect(transport);
}, 60_000);

afterAll(async () => {
  await client?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(libraryHome, { recursive: true, force: true });
});

describe("MCP server (stdio)", () => {
  it("lists the studio's tools with input schemas", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ["doctor", "init_repo", "new_project", "write_project_file", "lint", "check", "stills", "board", "board_critique", "animatic", "board_review", "contact_sheet", "render", "direction", "mix", "video_review", "av_critic", "campaign", "product_proof", "release", "score", "compare", "verdict", "feedback", "restore", "similar", "catalog"]) {
      expect(names).toContain(n);
    }
    expect(tools.find((t) => t.name === "check")?.inputSchema.properties).toHaveProperty("deep");
  });

  it("exposes a separate critic prompt and no decision or local file input", async () => {
    const prompt = await client.getPrompt({ name: "board-critique", arguments: { slug: "demo", cut: "15", aspect: "9:16" } });
    expect((prompt.messages[0].content as { text: string }).text).toContain("demo · 15s · 9:16");
    const { tools } = await client.listTools();
    expect(tools.find(t => t.name === "board_review")?.inputSchema.properties).not.toHaveProperty("decision");
    expect(tools.find(t => t.name === "board_critique")?.inputSchema.properties).not.toHaveProperty("file");
    expect(tools.find(t => t.name === "board_compare")?.inputSchema.required).toEqual(["slug", "animatic"]);
    expect((await call("board_compare", { slug: "demo", animatic: "latest" })).isError).toBe(true);
    expect((await call("board_compare", { slug: "demo", animatic: "a".repeat(64), file: "review.mp4" })).isError).toBe(true);
    expect((await call("board_review", { slug: "demo", decision: "approve" })).isError).toBe(true);
    expect((await call("board_critique", { slug: "demo", file: "brief.md" })).isError).toBe(true);
  });

  it("similar refuses an empty list before running any projects", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "similar");
    expect(tool?.annotations?.readOnlyHint).toBe(false);
    const r = await call("similar", { slug: "demo", against: [] });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("against");
  });

  it("sets up a repo and scaffolds a project that lints clean", async () => {
    const init = await call("init_repo");
    expect(init.isError).toBeFalsy();
    const created = await call("new_project", { slug: "demo", aspect: "9:16" });
    expect(created.isError).toBeFalsy();
    expect((await call("product_proof", { slug: "demo" })).structuredContent).toMatchObject({ ok: true });
    expect((await call("shot_assets", { slug: "demo" })).structuredContent).toMatchObject({ ok: true, ready: false });
    expect((await call("shot_assets", { slug: "demo", require: true })).structuredContent).toMatchObject({ ok: false, exitCode: 1 });
    const lint = await call("lint", { slug: "demo", fast: true });
    expect(lint.isError).toBeFalsy();
    expect(lint.structuredContent).toMatchObject({ ok: true, errors: 0 });
    const tl = await call("timeline", { slug: "demo" });
    expect((tl.structuredContent?.timeline as { scenes: unknown[] }).scenes.length).toBeGreaterThan(0);
    const list = await call("list_projects");
    expect(list.structuredContent?.projects).toEqual([expect.objectContaining({ slug: "demo", aspect: "9:16" })]);
  }, 120_000);

  it("returns an upstream concept brief without access to files, votes or private memory by default", async () => {
    const r = await call("concept_brief", { slug: "demo" });
    expect(r.structuredContent?.prompts).toHaveLength(3);
    expect(r.structuredContent?.brief).toBeTruthy();
    expect(r.structuredContent).not.toHaveProperty("memory");
    expect(r.structuredContent).not.toHaveProperty("library");
    for (const extra of [{ choice: "none" }, { file: "concepts.json" }, { tags: ["dashboard"] }])
      expect((await call("concept_brief", { slug: "demo", ...extra })).isError).toBe(true);
  }, 30_000);

  it("selects studio references without exposing local curation or private entries", async () => {
    const tags = ["control", "tracking"];
    const found = await call("library_select", { tags });
    expect(found.structuredContent?.entries).toMatchObject([
      { id: "studio/tempo-turn", outcome: "reference" }, { id: "studio/passage-crop", outcome: "rejected" },
    ]);
    for (const [tool, options] of [["concept_brief", {}], ["direction", { launch: true }]] as const) {
      const result = await call(tool, { slug: "demo", library: tags, ...options });
      expect(result.structuredContent?.library).toEqual(found.structuredContent?.entries);
      expect(result.structuredContent).not.toHaveProperty("memory");
    }
    for (const extra of [{ slug: "demo" }, { promote: "entry/1" }, { scope: "private" }, { tags: ["control,tracking"] }])
      expect((await call("library_select", { tags, ...extra })).isError).toBe(true);
  }, 45_000);

  it("plans a protected revision over stdio without echoing copy or changing the project", async () => {
    const slug = "revision-check";
    const dir = join(repo, "projects", slug);
    const board = join(dir, "storyboard.json");
    const original = JSON.stringify({
      title: "Test", format: { aspect: "16:9", fps: 30 },
      scenes: [
        { id: "open", duration: 2, intent: "Show the control" },
        { id: "close", duration: 3, intent: "Land the name", text: { line: "Original" } },
      ],
    });
    mkdirSync(dir, { recursive: true });
    writeFileSync(board, original);
    const tool = (await client.listTools()).tools.find(t => t.name === "revision_plan");
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.inputSchema.required).toEqual(["slug", "request"]);
    const copy = "PRIVATE-COPY-TEST";
    const edits = [{ scene: "close", at: 2.5, text: { line: copy } }];
    const request = { version: 1, locks: [{ kind: "picture", scene: "open", from: 6, to: 24 }], edits };
    const ok = await call("revision_plan", { slug, request });
    expect(ok.structuredContent).toMatchObject({
      exitCode: 0, ok: true, frames: 150, ranges: [{ before: 6, after: 6, count: 18 }],
    });
    expect(JSON.stringify(ok)).not.toContain(copy);
    const blocked = await call("revision_plan", { slug, request: { ...request, locks: [{ kind: "copy", scene: "close" }] } });
    expect(blocked.structuredContent).toMatchObject({ ok: false, exitCode: 1 });
    expect(JSON.stringify(blocked)).toContain("Locked copy");
    expect(JSON.stringify(blocked)).not.toContain(copy);
    for (const extra of [
      { file: "request.json" }, { unlock: true }, { pin: true }, { create: "candidate" },
      { request: { ...request, [copy]: true } }, { request: { ...request, edits: [{ text: { line: copy } }] } },
    ]) {
      const refused = await call("revision_plan", { slug, request, ...extra });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused)).not.toContain(copy);
    }
    expect(serverStderr).not.toContain(copy);
    expect(readdirSync(dir)).toEqual(["storyboard.json"]);
    expect(readFileSync(board, "utf8")).toBe(original);
    // A JSON parse error from the CLI can contain a slice of the source.
    writeFileSync(board, copy);
    const invalid = await call("revision_plan", { slug, request });
    expect(invalid.isError).toBe(true);
    expect(JSON.stringify(invalid)).not.toContain(copy);
    writeFileSync(board, original);
  }, 60_000);

  it("compares a project's structure with the others", async () => {
    for (const slug of ["twin", "third", "spare"]) expect((await call("new_project", { slug, aspect: "9:16" })).isError).toBeFalsy();
    const r = await call("similar", { slug: "demo", against: ["twin", "third"], top: 1 });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ slug: "demo", compared: ["twin", "third"], skipped: [] });
    expect(r.structuredContent?.matches).toEqual([expect.objectContaining({ overall: 1, joins: null })]);
    expect(r.content[0].text).toContain("compared with 2 film(s)");
  }, 120_000);

  it("edits planning files and reports board problems separately",async()=>{
    const write=(path:string, content:string)=>call("write_project_file",{slug:"demo",path,content});
    expect((await write("board/art/x.svg","<svg/>")).isError).toBeFalsy();
    expect((await write("board/board.json","{")).isError).toBeFalsy();
    const result=await call("lint",{slug:"demo",storyboardOnly:true});
    expect(result.structuredContent?.findings).toContainEqual(expect.objectContaining({rule:"board"}));
    await write("board/board.json",JSON.stringify({version:1,panels:[]}));
  });

  it("writes sources through the sandbox and returns lint findings", async () => {
    const bad = await call("write_project_file", { slug: "demo", path: "scenes/hook.tsx", content: "export default 1;\n" });
    const lint = bad.structuredContent?.lint as { ok: boolean; findings: Array<{ rule: string; source: string }> };
    expect(lint.ok).toBe(false);
    expect(lint.findings.map((f) => `${f.source}:${f.rule}`)).toContain("build:scene-export");
    const files = await call("list_project_files", { slug: "demo" });
    expect((files.structuredContent?.files as Array<{ path: string }>).map((f) => f.path)).toContain("scenes/hook.tsx");
    expect((await call("read_project_file", { slug: "demo", path: "scenes/hook.tsx" })).content[0].text).toBe("export default 1;\n");
  }, 120_000);

  it("refuses paths outside a project's sources", async () => {
    for (const path of ["board/art/x.png", "board/../x", "../../package.json", "scenes/../../x.tsx", "/etc/passwd", "build/index.html", ".continuity/state.json", "scenes/x.js"]) {
      const r = await call("write_project_file", { slug: "demo", path, content: "x" });
      expect(r.isError, path).toBe(true);
      expect((await call("read_project_file", { slug: "demo", path })).isError, path).toBe(true);
    }
    expect((await call("new_project", { slug: "../evil" })).isError).toBe(true);
  });

  it("records a tie, and an agent's pick as an agent's", async () => {
    expect((await call("new_project", { slug: "pair", aspect: "16:9" })).isError).toBeFalsy();
    const state = join(repo, "projects", "pair", ".continuity");
    mkdirSync(state, { recursive: true });
    const iterations = [1, 2].map((n) => ({ n, hash: `h${n}`, createdAt: "" }));
    writeFileSync(join(state, "state.json"), JSON.stringify({ iterations, verdicts: [] }));
    const two = { slug: "pair", a: 1, b: 2 };
    expect((await call("verdict", { ...two, winner: "tie", reason: "the passes disagree" })).structuredContent).toMatchObject({ outcome: "tie", winner: null, by: "agent", verdicts: 1 });
    expect((await call("verdict", { ...two, winner: 2, by: "owner", no_reason: true })).structuredContent).toMatchObject({ outcome: "b", winner: 2, by: "owner", verdicts: 2 });
    expect((await call("verdict", { ...two, winner: "later" })).isError).toBe(true);
    expect((await call("status", { slug: "pair" })).structuredContent?.verdicts).toMatchObject([{ reason: "the passes disagree" }, { reason: null }]);
  }, 120_000);

  it("keeps the user's words as they were typed", async () => {
    const words = '--keep "the opening", `$HOME` 👍\n\n  and slow the rest  ';
    expect((await call("feedback", { slug: "demo", words, scene: "hook", at: 1.5 })).structuredContent).toMatchObject({ id: "d1", words, scene: "hook", time: 1.5, iteration: null, total: 1 });
    expect((await call("feedback", { slug: "demo" })).structuredContent?.feedback).toMatchObject([{ id: "d1", words }]);
    expect((await call("feedback", { slug: "demo", words: "" })).isError).toBe(true);
  }, 120_000);

  it("serves the guides as resources and the workflows as prompts", async () => {
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(expect.arrayContaining(["continuity://guide/campaign", "continuity://guide/industrial", "continuity://guide/motion-craft", "continuity://guide/continuity/reference/api.md"]));
    const guide = await client.readResource({ uri: "continuity://guide/motion-craft" });
    const body = (guide.contents[0] as { text: string }).text;
    expect(body).toContain("contact_sheet"); // CLI → tool mapping header
    expect(body.length).toBeGreaterThan(2000);
    const prompt = await client.getPrompt({ name: "make-video", arguments: { brief: "A 15s reel for a note-taking app" } });
    expect((prompt.messages[0].content as { text: string }).text).toContain("contact_sheet");
    const review = await client.getPrompt({ name: "review", arguments: { slug: "demo" } });
    expect((review.messages[0].content as { text: string }).text).toContain("score");
  });

  it("returns the catalog and keeps stdout protocol-only", async () => {
    const cat = await call("catalog");
    expect(cat.content[0].text).toContain("## Timeline lint rules");
    // Anything the server printed outside JSON-RPC would have broken the client; logs go to stderr.
    expect(serverStderr).toContain("continuity MCP server ready");
  });
});

(slow ? describe : describe.skip)("MCP server — browser tools", () => {
  it("restores a clean scene, gates it, and returns stills + contact sheet as images", async () => {
    // Put the template scene back (the sandbox test broke it) by recreating the project.
    rmSync(join(repo, "projects", "demo"), { recursive: true, force: true });
    expect((await call("new_project", { slug: "demo", aspect: "9:16" })).isError).toBeFalsy();
    const check = await call("check", { slug: "demo" });
    expect(check.structuredContent).toMatchObject({ ok: true, errors: 0, iteration: 1 });

    for (const [tool, args] of [["stills", { slug: "demo" }], ["contact_sheet", { slug: "demo" }], ["motion_strip", { slug: "demo", scene: "hook" }]] as const) {
      const r = await call(tool, args);
      const images = r.content.filter((c) => c.type === "image");
      expect(images.length, tool).toBeGreaterThan(0);
      for (const img of images) {
        expect(img.mimeType).toBe("image/png");
        const meta = await sharp(Buffer.from(img.data!, "base64")).metadata();
        expect(Math.max(meta.width!, meta.height!), tool).toBeLessThanOrEqual(1568);
      }
    }
  }, 300_000);

  it("returns a storyboard sheet and five poses before any scene exists", async () => {
    cpSync(join(PKG_ROOT, "tests/fixtures/ledgerly"), join(repo, "projects/ledgerly"), { recursive: true });
    const r = await call("board", { slug: "ledgerly" });
    expect(r.structuredContent).toMatchObject({ ok: true, frames: 420 });
    const images = r.content.filter(c => c.type === "image");
    expect(images).toHaveLength(6);
    for (const img of images) {
      expect(img.mimeType).toBe("image/png");
      const meta = await sharp(Buffer.from(img.data!, "base64")).metadata();
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1568);
    }
  }, 180_000);

  it("reviews a scene-free board, keeps private feedback and exposes no planning approval", async () => {
    const slug = "planning";
    cpSync(join(PKG_ROOT, "tests/fixtures/ledgerly"), join(repo, "projects", slug), { recursive: true });
    const first = await call("board_critique", { slug });
    const packet = first.structuredContent!;
    expect(packet, first.content[0].text).toMatchObject({ status: { ready: false }, frames: 420 });
    expect(first.content.filter(c => c.type === "image")).toHaveLength(6);
    const template = packet.template as { panels: Record<string, unknown>[] };
    const marker = "PRIVATE PLANNING SENTINEL";
    const critique = {
      ...template, viewed: true, independent: true, disposition: "present", story: marker, originality: "test", keep: "test",
      panels: template.panels.map(p => ({ ...p, observation: marker, severity: "keep" })),
    };
    const result = await call("board_critique", { slug, critique });
    expect(result.structuredContent, result.content[0].text).toMatchObject({ status: { ready: true } });
    expect(JSON.stringify(result)).not.toContain(marker);
    const plan = await call("animatic", { slug });
    expect(plan.structuredContent, plan.content[0].text).toMatchObject({ silent: true, frames: 420, boardDigest: packet.digest });
    const timing = plan.structuredContent?.digest;
    const drawing = await call("animatic", { slug, drawn: true });
    expect(drawing.structuredContent, drawing.content[0].text).toMatchObject({ study: "drawn", boardDigest: packet.digest });
    expect(drawing.structuredContent?.digest).not.toEqual(timing);
    const note = await call("feedback", { slug, words: marker, animatic: timing, at: 5 });
    expect(note.structuredContent).toMatchObject({ iteration: null, planning: { board: packet.digest, animatic: timing } });
    expect(JSON.stringify(await call("feedback", { slug }))).not.toContain(marker);
    const review = await call("board_review", { slug, require: true });
    expect(review.structuredContent).toMatchObject({
      exitCode: 1, approved: false, timing: { state: "pending" }, animatic: { digest: timing }, history: [],
    });
    expect(JSON.stringify(review)).not.toContain(marker);
  }, 300_000);

  it("renders a draft with clean QC", async () => {
    const r = await call("render", { slug: "demo", draft: true });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ ok: true, draft: true });
    expect(String(r.structuredContent?.output)).toMatch(/demo-.*-draft\.mp4$/);
  }, 300_000);

  it("compares pilot treatments and returns encoded evidence without approving a draft", async () => {
    const pilot = await call("direction", { slug: "demo", scene: "hook", a: "cinematic", b: "editorial" });
    expect(pilot.structuredContent).toMatchObject({ identical: false });
    expect(pilot.content.some(c => c.type === "image")).toBe(true);
    const review = await call("video_review", { slug: "demo", at: [0.35] });
    expect(review.structuredContent).toMatchObject({ video: "render-draft.mp4", audio: { present: false } });
    expect(review.content.filter(c => c.type === "image").length).toBeGreaterThanOrEqual(2);
    expect((await call("av_critic", { slug: "demo" })).structuredContent).toMatchObject({
      winner: { slug: "demo", audio: { present: false } }, trials: [],
    });
    const marks = { slug: "demo", playback: "sampled", intent: 4, composition: 4, typography: 4, temporal: 4, craft: 4 };
    expect((await call("score", marks)).structuredContent).toMatchObject({ passesBar: true });
    expect((await call("release", { slug: "demo" })).structuredContent).toMatchObject({ ok: false });
    await call("write_project_file", { slug: "demo", path: "brief.md", content: "A new objective" });
    expect((await call("score", marks)).isError).toBe(true);
    // Once the sources move on, only naming the iteration reaches it.
    await call("write_project_file", { slug: "demo", path: "scenes/hook.tsx", content: "export default 1;\n" });
    const unnamed = { slug: "demo", intent: 4, composition: 4, typography: 4, temporal: 4, craft: 4 };
    expect((await call("score", unnamed)).isError).toBe(true);
    expect((await call("score", { ...unnamed, iteration: 9 })).content[0].text).toContain("iteration 9 not found");
    expect((await call("score", { ...unnamed, iteration: 1 })).structuredContent).toMatchObject({ iteration: 1, review: "002" });
  }, 300_000);
});

it.skipIf(!slow)("checks campaign checkpoints over stdio", async () => {
  await call("init_repo");
  const slug = "series";
  await call("new_project", { slug, aspect: "16:9" });
  for (const id of ["headline", "absent"]) {
    const content = JSON.stringify({ aspects: ["16:9", "1:1"], cuts: [{
      seconds: 3, intent: "Introduce the promise", shots: [{ id: "hook", review: [{ at: 2, elements: [id] }] }],
    }] });
    expect((await call("write_project_file", { slug, path: "campaign.json", content })).isError).toBeFalsy();
    const result = await call("campaign", { slug, aspect: "16:9", mode: "preview" });
    expect(result.structuredContent).toMatchObject({ ok: id === "headline", variants: [
      { aspect: "16:9", ok: id === "headline" },
    ] });
    if (id === "absent") expect(JSON.stringify(result.structuredContent)).toContain("hook.absent is missing");
    else expect(result.structuredContent?.viewer).toMatch(/index\.html$/);
  }
}, 120_000);
