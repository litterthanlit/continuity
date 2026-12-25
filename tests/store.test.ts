/**
 * The iteration store against a throwaway repo. The work root is fixed when src/paths.ts is first
 * imported, so CT_ROOT is set before the store is imported: every import of engine code in this
 * file is dynamic for that reason. Do not add a static import of anything under src/.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let root: string;
let store: typeof import("../src/cli/lib/store.js");
let sourceHash: typeof import("../src/build/hash.js").sourceHash;
const previousRoot = process.env.CT_ROOT;
const sceneFile = () => join(root, "projects", "demo", "scenes", "a.tsx");

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ct-store-"));
  writeFileSync(join(root, "continuity.json"), "{}");
  mkdirSync(join(root, "projects", "demo", "scenes"), { recursive: true });
  writeFileSync(join(root, "projects", "demo", "storyboard.json"), "{}");
  writeFileSync(sceneFile(), "export default 1;\n");
  process.env.CT_ROOT = root;
  const paths = await import("../src/paths.js");
  // If this fails, src/paths.ts was imported before CT_ROOT was set and the tests would write into the real repo.
  expect(paths.PROJECTS_DIR).toBe(join(root, "projects"));
  store = await import("../src/cli/lib/store.js");
  ({ sourceHash } = await import("../src/build/hash.js"));
});

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

describe("recordCheck", () => {
  it("records the gate on the iteration of the sources that were audited", () => {
    const r = store.recordCheck("demo", sourceHash("demo").combined, []);
    expect(r.stale).toBe(false);
    expect(existsSync(r.findingsFile!)).toBe(true);
    expect(store.readState("demo").iterations.at(-1)!.gate?.ok).toBe(true);
  });

  it("records nothing when the sources changed while the check ran", () => {
    const built = sourceHash("demo").combined;
    writeFileSync(sceneFile(), "export default 2;\n");
    const r = store.recordCheck("demo", built, []);
    expect(r.stale).toBe(true);
    expect(r.findingsFile).toBeNull();
    expect(r.findings.map((f) => `${f.severity}:${f.rule}`)).toEqual(["error:sources-changed"]);
    const last = store.readState("demo").iterations.at(-1)!;
    expect(last.hash).toBe(sourceHash("demo").combined);
    expect(last.gate).toBeUndefined();
    expect(existsSync(join(store.iterationDir("demo", last.n), "findings.json"))).toBe(false);
  });

  it("a scene check stores its findings and never sets the gate", () => {
    writeFileSync(sceneFile(), "export default 3;\n");
    const r = store.recordCheck("demo", sourceHash("demo").combined, [], "a");
    expect(r.findingsFile!.endsWith("findings-a.json")).toBe(true);
    expect(store.readState("demo").iterations.at(-1)!.gate).toBeUndefined();
  });

  it("an error finding records a failed gate", () => {
    writeFileSync(sceneFile(), "export default 4;\n");
    store.recordCheck("demo", sourceHash("demo").combined, [{ source: "lint", rule: "read-time", severity: "error", message: "x" }]);
    expect(store.readState("demo").iterations.at(-1)!.gate).toMatchObject({ ok: false, errors: 1 });
  });
});

describe("iterationForHash", () => {
  it("returns the newest iteration with that hash", () => {
    const gate = { ok: true, errors: 0, warnings: 0, at: "" };
    const state = {
      verdicts: [],
      iterations: [
        { n: 1, hash: "aaa", createdAt: "" },
        { n: 2, hash: "bbb", createdAt: "" },
        { n: 3, hash: "aaa", createdAt: "", gate },
      ],
    };
    expect(store.iterationForHash(state, "aaa")?.n).toBe(3);
    expect(store.iterationForHash(state, "zzz")).toBeUndefined();
  });
});

describe("restoreIteration", () => {
  it("keeps edits that were never snapshotted as an iteration before replacing them", () => {
    writeFileSync(sceneFile(), "export default 10;\n");
    const first = store.currentIteration("demo").n;
    writeFileSync(sceneFile(), "export default 11;\n");
    const { saved, unsaved } = store.restoreIteration("demo", first);
    expect(unsaved).toEqual([]);
    expect(readFileSync(sceneFile(), "utf8")).toBe("export default 10;\n");
    expect(saved).toBeGreaterThan(first);
    expect(readFileSync(join(store.iterationDir("demo", saved), "src", "scenes", "a.tsx"), "utf8")).toBe("export default 11;\n");
  });
});

it("restores the treatment and sound cues with the source snapshot", () => {
  const files = ["direction.json", "sound.json"].map(f => join(root, "projects", "demo", f));
  for (const f of files) writeFileSync(f, "first");
  const original = store.currentIteration("demo").n;
  for (const f of files) writeFileSync(f, "second");
  store.restoreIteration("demo", original);
  for (const f of files) expect(readFileSync(f, "utf8")).toBe("first");
});

describe("restoreIteration covers every hashed file", () => {
  const file = (...p: string[]) => join(root, "projects", "demo", ...p);
  const read = (p: string) => readFileSync(p, "utf8");
  const writeExtras = (content: string) => {
    mkdirSync(file("shared"), { recursive: true });
    writeFileSync(file("sound-6s.json"), content);
    writeFileSync(file("shared", "layout.ts"), content);
  };

  it("restores files and folders outside the old fixed list", () => {
    writeExtras("first");
    const original = store.currentIteration("demo");
    writeExtras("second");
    expect(store.restoreIteration("demo", original.n).unsaved).toEqual([]);
    expect(read(file("sound-6s.json"))).toBe("first");
    expect(read(file("shared", "layout.ts"))).toBe("first");
    expect(sourceHash("demo").combined).toBe(original.record.hash);
  });

  it("removes a file added after the iteration and keeps it in the saved snapshot", () => {
    const original = store.currentIteration("demo").n;
    writeFileSync(file("added.json"), "new");
    const { saved } = store.restoreIteration("demo", original);
    expect(existsSync(file("added.json"))).toBe(false);
    expect(read(join(store.iterationDir("demo", saved), "src", "added.json"))).toBe("new");
  });

  it("leaves brief.md alone", () => {
    writeFileSync(file("brief.md"), "first brief");
    writeFileSync(sceneFile(), "export default 20;\n");
    const original = store.currentIteration("demo").n;
    writeFileSync(file("brief.md"), "second brief");
    writeFileSync(sceneFile(), "export default 21;\n");
    store.restoreIteration("demo", original);
    expect(read(file("brief.md"))).toBe("second brief");
  });

  it("leaves what a legacy iteration never recorded, and reports it", () => {
    writeExtras("first");
    writeFileSync(sceneFile(), "export default 30;\n");
    const original = store.currentIteration("demo").n;
    const state = store.readState("demo");
    delete state.iterations.find((i) => i.n === original)!.complete;
    store.writeState("demo", state);
    rmSync(join(store.iterationDir("demo", original), "src", "sound-6s.json"));
    writeFileSync(file("sound-6s.json"), "second");
    writeFileSync(sceneFile(), "export default 31;\n");
    expect(store.restoreIteration("demo", original).unsaved).toEqual(["sound-6s.json"]);
    expect(read(file("sound-6s.json"))).toBe("second");
    expect(read(sceneFile())).toBe("export default 30;\n");
  });

  it("does not delete through a symlinked assets folder", () => {
    const outside = join(root, "shared-assets");
    mkdirSync(outside);
    writeFileSync(join(outside, "logo.svg"), "<svg/>");
    rmSync(file("assets"), { recursive: true, force: true });
    symlinkSync(outside, file("assets"), "dir");
    const original = store.currentIteration("demo").n;
    writeFileSync(sceneFile(), "export default 40;\n");
    store.restoreIteration("demo", original);
    expect(read(join(outside, "logo.svg"))).toBe("<svg/>");
    expect(read(file("assets", "logo.svg"))).toBe("<svg/>");
    // again with nothing changed, so the existing snapshot (which holds the link) is refreshed
    store.restoreIteration("demo", original);
    expect(read(join(outside, "logo.svg"))).toBe("<svg/>");
    expect(read(file("assets", "logo.svg"))).toBe("<svg/>");
  });

  it("leaves a folder of only markdown where it is", () => {
    const original = store.currentIteration("demo").n;
    mkdirSync(file("research", "raw"), { recursive: true });
    writeFileSync(file("research", "raw", "interviews.md"), "notes");
    store.restoreIteration("demo", original);
    expect(read(file("research", "raw", "interviews.md"))).toBe("notes");
  });

  it("keeps markdown edited since the last iteration in the saved snapshot", () => {
    writeExtras("first");
    writeFileSync(file("shared", "notes.md"), "v1");
    writeFileSync(sceneFile(), "export default 50;\n");
    const older = store.currentIteration("demo").n;
    writeFileSync(sceneFile(), "export default 51;\n");
    const latest = store.currentIteration("demo").n;
    writeFileSync(file("shared", "notes.md"), "v2");
    const { saved } = store.restoreIteration("demo", older);
    expect(saved).toBe(latest);
    expect(read(join(store.iterationDir("demo", saved), "src", "shared", "notes.md"))).toBe("v2");
  });

  it("saves a folder that holds only markdown now before putting back its older files", () => {
    mkdirSync(file("data"), { recursive: true });
    writeFileSync(file("data", "points.json"), "[]");
    const original = store.currentIteration("demo").n;
    rmSync(file("data", "points.json"));
    writeFileSync(file("data", "why.md"), "removed the points");
    const { saved } = store.restoreIteration("demo", original);
    expect(read(file("data", "points.json"))).toBe("[]");
    expect(read(join(store.iterationDir("demo", saved), "src", "data", "why.md"))).toBe("removed the points");
  });
});

it("invalidates review when only the brief or the encoded bytes change", async () => {
  const { digest, editorialHash, validReview } = await import("../src/cli/lib/review.js");
  const slug = "demo";
  const it = store.currentIteration(slug);
  const video = "render.mp4";
  const file = join(it.dir, video);
  const brief = join(root, "projects", slug, "brief.md");
  writeFileSync(file, "first");
  writeFileSync(brief, "one");
  const hash = it.record.hash;
  writeFileSync(join(it.dir, "review.json"), JSON.stringify({ video, hash, digest: digest(file), editorial: editorialHash(slug) }));
  expect(validReview(slug, it.dir, hash)).toBeDefined();
  writeFileSync(brief, "two");
  expect(validReview(slug, it.dir, hash)).toBeUndefined();
  writeFileSync(brief, "one");
  writeFileSync(file, "replacement");
  expect(validReview(slug, it.dir, hash)).toBeUndefined();
});

it("board edits and restore leave the check and planning files independent",()=>{
  const dir=join(root,"projects","demo");
  const original=sourceHash("demo");
  store.recordCheck("demo",original.combined,[]);
  const n=store.currentIteration("demo").n;
  mkdirSync(join(dir,"board"),{recursive:true});
  for(const s of ["{}","invalid"]) {
    writeFileSync(join(dir,"board","board.json"),s);
    expect(sourceHash("demo")).toEqual(original);
    expect(store.currentIteration("demo").record.gate?.ok).toBe(true);
  }
  mkdirSync(join(dir,"lib","board"),{recursive:true});
  writeFileSync(join(dir,"lib","board","x.ts"),"x");
  expect(sourceHash("demo")).not.toEqual(original);
  store.restoreIteration("demo",n);
  expect(readFileSync(join(dir,"board","board.json"),"utf8")).toBe("invalid");
});

it("reports one shared error per cut with all affected shapes, even while the mixes are missing",async()=>{
  const {cpSync}=await import("node:fs");
  const {loadBoard}=await import("../src/cli/lib/board.js");
  const dir=join(root,"projects","tempo");
  mkdirSync(join(dir,"board"),{recursive:true});
  for(const name of ["storyboard.json","campaign.json"]) cpSync(join("projects","tempo",name),join(dir,name));
  const manifest=JSON.parse(readFileSync(join(dir,"campaign.json"),"utf8"));
  manifest.cuts[1].shots[0].beats=[];
  writeFileSync(join(dir,"campaign.json"),JSON.stringify(manifest));
  writeFileSync(join(dir,"board/board.json"),JSON.stringify({version:1,panels:[
    {scene:"set",id:"turn",frames:[{at:"turn",place:{}}]},
    {scene:"detail",id:"detail",frames:[{at:"start",place:{}}]},
  ]}));
  const {findings,views}=await loadBoard("tempo");
  expect(views).toHaveLength(13);
  expect(findings.filter(f=>f.rule==="music")).toHaveLength(1);
  const errors=findings.filter(f=>f.rule==="board"&&f.severity==="error");
  expect(errors).toHaveLength(1);
  expect(errors[0].data?.views).toEqual(manifest.aspects.map((aspect:string)=>({seconds:15,aspect})));
  writeFileSync(join(dir,"storyboard.json"),"{");
  expect(await loadBoard("tempo")).toMatchObject({views:[],findings:[{rule:"storyboard-json"}]});
});
