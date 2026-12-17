# MARVEL 4.5 command-line runner

`marvel45.js` runs the MARVEL 4.5 engine (`build/marvel.js` + `build/marvel.wasm`) under Node, with no browser.
It makes the same engine calls as `doStart()` in `process.js`, so a run gives the same results as the web app
with the same settings. It needs Node 20 or later (tested on v22.22.1) and has no dependencies.

## Usage

```
node cli/marvel45.js <transitions> <segments> <outdir> [--nqn 6] [--boot] [--bootiter 100]
                     [--unc 2] [--minsize 1] [--seed N]
```

| Option | Default | Meaning |
|---|---|---|
| `--nqn` | 6 | Number of quantum numbers per state. |
| `--boot` | off | Run the bootstrap uncertainty estimate. |
| `--bootiter` | 100 | Number of bootstrap iterations. |
| `--unc` | 2 | Which transitions column is the uncertainty: 1 = column 2, 2 = column 3 (the app's default). |
| `--minsize` | 1 | Smallest component solved. The app fixes this at 1. |
| `--seed` | random | Seed for the bootstrap (an integer from 0 to 4294967295). |

All output files the engine writes (`EnergyLevels.txt`, `Components.txt`, `BadLines.txt`,
`CheckTransitions.txt`, `NewTransitions.txt`, `Bootstrap.txt` and so on) are copied to `<outdir>`.
`run.log` records the settings, the seed and the engine's printed output. `error.txt` holds the
engine's error message and is empty on success. The exit code is 0 on success and 1 on an engine error.

Example, using the test case in `tests/inputs`:

```
node cli/marvel45.js tests/inputs/transitions_HO35Cl_2023.txt tests/inputs/auto_segments_HO35Cl_2023.txt out --boot --seed 1
```

Each run handles one case. To run several, call the script once per case.

To run a different build of the engine, set `MARVEL45_DIR` to a folder that contains `build/marvel.js`.

## Seed

The engine's bootstrap gets its random numbers from C++ `std::random_device`. In the WebAssembly build this
reads `crypto.getRandomValues`. Before it loads the engine, the script replaces that function with a seeded
generator (mulberry32), so two runs with the same `--seed` give identical output. This does not change the
engine itself.

If `--seed` is not given, a random seed is drawn. Results then vary between runs, as in the app, but the seed
is written to `run.log`, so any run can be repeated.

With `--boot`, `EnergyLevels.txt` also depends on the seed, as well as `Bootstrap.txt`.

## Tests

```
node --test cli/*.test.js
```

The suite runs the HO35Cl 2023 test case from `tests/inputs` five times, each in its own process, and takes
about 5 seconds. It checks:

1. The clean case solves, with at least 1000 levels and a ground level at zero.
2. The energies for the clean and the bad input agree with the published expected results within
   1e-5 cm-1, for every one of the 5760 states.
3. The clean input gives no wrong lines. The bad input gives 7052, including the shifted line `95BeNaFuMo.33`.
4. The same seed repeats the bootstrap exactly, a different seed changes it, and `run.log` records the seed.
5. `EnergyLevels.txt` (no bootstrap) and `Bootstrap.txt` (`--seed 1 --bootiter 5`) match the snapshots in
   `test/expected`. Energies must agree within 1e-6 cm-1 and uncertainties within 0.1 %, so a rebuild that only
   changes the last digits still passes.

### Expected files

- `energies_unc_HO35Cl_2023.txt` and `energies_unc_HO35Cl_2023_bad.txt` are the expected results that were in
  `tests/results` until commit `8747d31`. They are unchanged (`git show 8747d31^:tests/results/<file>`). Their
  uncertainty column is zero throughout, so only the energies are compared.
- `EnergyLevels_HO35Cl_2023.txt` and `Bootstrap_HO35Cl_2023_seed1_iter5.txt` are snapshots made by this
  script. The bootstrap snapshot holds only for the seeded generator in `marvel45.js`. If that generator
  changes, or a new engine build changes the results on purpose, make the snapshots again:

```
node cli/marvel45.js tests/inputs/transitions_HO35Cl_2023.txt tests/inputs/auto_segments_HO35Cl_2023.txt out_plain
cp out_plain/EnergyLevels.txt cli/test/expected/EnergyLevels_HO35Cl_2023.txt
node cli/marvel45.js tests/inputs/transitions_HO35Cl_2023.txt tests/inputs/auto_segments_HO35Cl_2023.txt out_boot --boot --bootiter 5 --seed 1
cp out_boot/Bootstrap.txt cli/test/expected/Bootstrap_HO35Cl_2023_seed1_iter5.txt
```

## Validation

Checked on 2026-12-01 with the HO35Cl 2023 test case.

- The `build/` in this repository (uploaded 2026-10-29) and the build in the v4.5 release zip have different
  `marvel.wasm` and `marvel.js` files. They give byte-identical `EnergyLevels.txt` without the bootstrap, and
  byte-identical `Bootstrap.txt` with `--seed 1 --bootiter 5`. The full test suite passes on both
  (`MARVEL45_DIR=<release folder> node --test cli/*.test.js`).
- Both builds match the published expected energies within 3.5e-6 cm-1 on all 5760 states, for the clean and
  the bad input. The expected files print 6 decimals, so part of this difference is more than rounding. The
  expected files were probably made with a different build.
- The line shifted by +1 cm-1 in the bad input moves state `0 0 0 21 5 17` by +0.536 cm-1 in both the engine
  output and the expected file.
