// Tests for cli/marvel45.js on the HO35Cl 2023 inputs in tests/inputs. Run: node --test cli/*.test.js
// Each case runs the CLI in its own process, because the engine module is a single shared instance.
const { test, before } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const ROOT = path.join(__dirname, "..");
const INP = path.join(ROOT, "tests", "inputs");
const EXP = path.join(__dirname, "test", "expected");
const SEG = path.join(INP, "auto_segments_HO35Cl_2023.txt");
const CLEAN = path.join(INP, "transitions_HO35Cl_2023.txt");
const BAD = path.join(INP, "transitions_HO35Cl_2023_bad.txt");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "marvel45_test_"));
const CASES = {
  clean: [CLEAN],
  bad: [BAD],
  seed1a: [CLEAN, "--boot", "--bootiter", "5", "--seed", "1"],
  seed1b: [CLEAN, "--boot", "--bootiter", "5", "--seed", "1"],
  seed2: [CLEAN, "--boot", "--bootiter", "5", "--seed", "2"],
};
const out = {};

before(() => Promise.all(Object.entries(CASES).map(([name, [trans, ...opts]]) => new Promise((resolve, reject) => {
  out[name] = path.join(tmp, name);
  execFile(process.execPath, [path.join(__dirname, "marvel45.js"), trans, SEG, out[name], ...opts],
    (e, stdout) => (e ? reject(new Error(`${name}: ${e.message}\n${stdout}`)) : resolve()));
}))));

const read = (name, file) => fs.readFileSync(path.join(out[name], file), "utf8");

// Rows of an energy-level table: { label: [numbers] }. Reads the engine's tab/space layout and the recovered
// fixtures' "label | energy | unc" layout. The label is the first 6 tokens (nqn = 6).
function table(text) {
  const rows = {};
  for (const line of text.split(/\r?\n/)) {
    const t = line.replace(/\|/g, " ").trim().split(/\s+/);
    if (t.length < 8 || !t.slice(0, 6).every((x) => /^-?\d+$/.test(x))) continue;
    rows[t.slice(0, 6).join(" ")] = t.slice(6).map(Number);
  }
  return rows;
}

// Same labels; columns in eCols within eTol absolute, columns in uCols within uRel relative, the rest exact.
function compare(got, want, { eCols, eTol, uCols = [], uRel = 0 }) {
  assert.deepStrictEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const [k, w] of Object.entries(want)) {
    const g = got[k];
    for (let c = 0; c < w.length; c++) {
      if (eCols.includes(c)) assert.ok(Math.abs(g[c] - w[c]) <= eTol, `${k} col ${c}: ${g[c]} vs ${w[c]}`);
      else if (uCols.includes(c)) {
        assert.ok(Math.abs(g[c] - w[c]) <= uRel * Math.max(Math.abs(g[c]), Math.abs(w[c])), `${k} col ${c}: ${g[c]} vs ${w[c]}`);
      } else assert.strictEqual(g[c], w[c], `${k} col ${c}`);
    }
  }
}

test("smoke: clean case solves with a zero ground level", () => {
  assert.strictEqual(read("clean", "error.txt"), "");
  const el = table(read("clean", "EnergyLevels.txt"));
  assert.ok(Object.keys(el).length >= 1000);
  assert.match(read("clean", "Components.txt"), /1\. component\s+nbEL=/);
  assert.strictEqual(el["0 0 0 0 0 0"][0], 0);
});

for (const [name, file] of [["clean", "energies_unc_HO35Cl_2023.txt"], ["bad", "energies_unc_HO35Cl_2023_bad.txt"]]) {
  test(`${name}: energies match the recovered upstream results within 1e-5 cm-1`, () => {
    const got = table(read(name, "EnergyLevels.txt"));
    const want = table(fs.readFileSync(path.join(EXP, file), "utf8"));
    for (const k of Object.keys(got)) got[k] = got[k].slice(0, 1);
    for (const k of Object.keys(want)) want[k] = want[k].slice(0, 1);
    compare(got, want, { eCols: [0], eTol: 1e-5 });
  });
}

test("validation: clean has no wrong lines, bad flags 7052 including 95BeNaFuMo.33", () => {
  assert.match(read("clean", "BadLines.txt"), /^nb of wrong lines = 0$/m);
  const bad = read("bad", "BadLines.txt");
  assert.match(bad, /^nb of wrong lines = 7052$/m);
  assert.match(bad, /\b95BeNaFuMo\.33\b/);
});

test("seed: same seed repeats the bootstrap, a different seed changes it, run.log records it", () => {
  assert.strictEqual(read("seed1a", "Bootstrap.txt"), read("seed1b", "Bootstrap.txt"));
  assert.notStrictEqual(read("seed1a", "Bootstrap.txt"), read("seed2", "Bootstrap.txt"));
  assert.match(read("seed1a", "run.log"), /\bseed=1\b/);
  assert.match(read("clean", "run.log"), /\bseed=\d+\b/);
});

test("snapshot: EnergyLevels.txt without bootstrap", () => {
  compare(table(read("clean", "EnergyLevels.txt")),
    table(fs.readFileSync(path.join(EXP, "EnergyLevels_HO35Cl_2023.txt"), "utf8")),
    { eCols: [0], eTol: 1e-6, uCols: [1], uRel: 1e-3 });
});

test("snapshot: Bootstrap.txt with --seed 1 --bootiter 5", () => {
  compare(table(read("seed1a", "Bootstrap.txt")),
    table(fs.readFileSync(path.join(EXP, "Bootstrap_HO35Cl_2023_seed1_iter5.txt"), "utf8")),
    { eCols: [0, 1], eTol: 1e-6, uCols: [2, 3, 4], uRel: 1e-3 });
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
