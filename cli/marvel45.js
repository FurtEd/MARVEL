#!/usr/bin/env node
// Run the MARVEL 4.5 engine (Emscripten build/marvel.js + marvel.wasm) under Node, one case per process.
//
// Usage: node cli/marvel45.js <trans> <segment> <outdir> [--nqn 6] [--boot] [--bootiter 100]
//                             [--unc 2] [--minsize 1] [--seed N]
//
// Mirrors process.js doStart(): the two files go to /transition and /segment in the Emscripten FS, then
// Module.processInputFile(seg, segName, trans, transName, dobootstrap, bootiter, nqn, unc, minSize),
// Module.runMARVEL(). Every file in getResultStorage().getOutputFiles() (plus Components.txt, NewTransitions.txt)
// is copied to <outdir>; engine stdout/stderr go to <outdir>/run.log, the error message to <outdir>/error.txt.
// unc: which transitions column is the uncertainty used: 1 = column 2, 2 = column 3 (process.js .incunc handler;
// the app's default is 2). minSize: smallest component solved; the app fixes it at 1 (input disabled in index.html).
//
// seed: the engine's bootstrap draws its randomness from std::random_device, which Emscripten routes to
// crypto.getRandomValues. Before marvel.js loads, that function is replaced with a seeded generator
// (mulberry32), so a run with --seed N is repeatable. Without --seed a random 32-bit seed is drawn.
// Either way the seed is written to run.log.
//
// Engine location: MARVEL45_DIR (a folder holding build/marvel.js), else this repo.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DIR = process.env.MARVEL45_DIR || path.join(__dirname, "..");

function parse(argv) {
  const o = { nqn: 6, boot: 0, bootiter: 100, unc: 2, minsize: 1, pos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--boot") o.boot = 1;
    else if (a.startsWith("--")) o[a.slice(2)] = Number(argv[++i]);
    else o.pos.push(a);
  }
  if (o.seed === undefined) o.seed = crypto.randomBytes(4).readUInt32LE();
  if (!Number.isInteger(o.seed) || o.seed < 0 || o.seed > 0xffffffff) {
    throw new Error(`--seed must be an integer in 0..4294967295, got ${o.seed}`);
  }
  return o;
}

function seedEntropy(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  globalThis.crypto.getRandomValues = (view) => {
    const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    for (let i = 0; i < b.length; i++) b[i] = next() & 255;
    return view;
  };
}

function run(trans, seg, out, o) {
  seedEntropy(o.seed);
  const log = [];
  // marvel.js binds its print to console.log/console.error at load time, so capture those.
  console.log = (...a) => log.push(a.join(" "));
  console.error = console.warn = console.log;
  const Module = require(path.join(DIR, "build", "marvel.js"));
  return new Promise((resolve) => {
    const go = () => {
      const FS = Module.FS;
      FS.writeFile("/segment", fs.readFileSync(seg));
      FS.writeFile("/transition", fs.readFileSync(trans));
      const t0 = Date.now();
      let err = "";
      try {
        Module.processInputFile("/segment", path.basename(seg), "/transition", path.basename(trans),
          o.boot, o.bootiter, o.nqn, o.unc, o.minsize);
        Module.runMARVEL();
        err = Module.getResultStorage().getErrorMessage() || "";
      } catch (e) {
        err = `exception: ${e && e.message ? e.message : e}`;
      }
      fs.mkdirSync(out, { recursive: true });
      const names = new Set(["Components.txt", "NewTransitions.txt"]);
      try {
        const v = Module.getResultStorage().getOutputFiles();
        for (let i = 0; i < v.size(); i++) names.add(path.basename(v.get(i)));
      } catch (e) { /* no result storage after an exception */ }
      const copied = [];
      for (const n of names) {
        if (FS.analyzePath("/" + n).exists) {
          fs.writeFileSync(path.join(out, n), FS.readFile("/" + n));
          copied.push(n);
        }
      }
      const args = `nqn=${o.nqn} boot=${o.boot} bootiter=${o.bootiter} unc=${o.unc} minsize=${o.minsize} seed=${o.seed}`;
      fs.writeFileSync(path.join(out, "run.log"),
        `MARVEL4.5 ${args}\nengine=${DIR}\ntrans=${trans}\nsegment=${seg}\nseconds=${(Date.now() - t0) / 1000}\n` +
        `files=${copied.join(" ")}\n---\n${log.join("\n")}\n`);
      fs.writeFileSync(path.join(out, "error.txt"), err ? err + "\n" : "");
      resolve({ err, copied });
    };
    if (Module.calledRun) go(); else Module.onRuntimeInitialized = go;
  });
}

const say = console.log.bind(console);
let o;
try { o = parse(process.argv.slice(2)); } catch (e) { say(e.message); process.exit(2); }
if (o.pos.length !== 3) { say("usage: marvel45.js <trans> <segment> <outdir> [options]"); process.exit(2); }
run(o.pos[0], o.pos[1], o.pos[2], o).then((r) => {
  say(`${o.pos[2]}: ${r.err ? "ERROR " + r.err.trim() : "ok"} (${r.copied.join(" ")}) seed=${o.seed}`);
  process.exit(r.err ? 1 : 0);
});
