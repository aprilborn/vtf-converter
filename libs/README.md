# Vendored libraries — DO NOT EDIT, DO NOT BUNDLE

These files are copied **verbatim** from the original VTF-Editor project
(https://github.com/rafradek/VTF-Editor). They are not part of the TypeScript
build and must never be converted, "modernised", linted, minified or imported
as ES modules.

| File | sha256 (first 16) | Role |
| --- | --- | --- |
| `dxt.js` | `92cb5add4401e8ae` | DXT1/DXT5 block compressor (hand-port of the ATI/AMD compressor) |
| `libgif.js` | `58d5ef45b7c2ce4f` | `SuperGif` — animated GIF decoder |
| `convert.worker.js` | — | ours; classic Web Worker that drives `dxt.js` |

## Why `dxt.js` cannot be bundled

`dxt.js` depends on **sloppy-mode implicit globals** — variables assigned
without `var`, which silently become globals in non-strict code and throw
`ReferenceError` under `"use strict"`. ES modules are always strict, so any
`import` of this file, or any bundler that wraps it in a module, breaks it on
the very first compressed block.

Examples (line numbers in this file):

- `dxt.js:195`, `:220` — `medianR`, `medianG`, `medianB` in `CalculateColourWeightings`
- `dxt.js:282`, `:288` — `nEndpointsl`, `nIndicesl`
- `dxt.js:432` — `nEndpointIndex0`, `nEndpointIndex1`
- `dxt.js:499` — `shortest`, `shortestIndex`
- `dxt.js:690` — `err`, `Err`, `ErrG`

It also keeps all of its working state in module-level scratch `TypedArray`s
(`dxt.js:67-114`), so it is **not reentrant**: one global scope = one
compressor. That is fine because each `Worker` is its own realm.

The only safe way to load it is `importScripts()` inside a **classic**
(non-module) worker. See `convert.worker.js`.

## Why this is not `new Worker(new URL(...), { type: 'module' })`

That exact expression is the pattern Angular's bundler (esbuild) detects; it
would compile the worker as an ES module, apply strict mode, and rewrite
`importScripts` — breaking `dxt.js`. The worker is therefore created from a
plain URL string resolved against `document.baseURI`; see
`src/app/core/vtf/worker/dxt-worker-pool.ts`.

## Why `libgif.js` runs on the main thread

`SuperGif` composites frames with `document.createElement('canvas')` and
`getContext('2d')` (`libgif.js:858`, `:862`, `:612`, `:765`). There is no
`document` in a worker, so GIF decoding happens on the main thread and only
the resulting pixels are transferred. It is loaded on demand by
`ScriptLoaderService`, not via `angular.json` `"scripts"`.

## If you think you need to change one of these files

You almost certainly don't. The DXT compressor's output is verified
byte-for-byte against the original implementation by
`src/app/core/vtf/worker/dxt-worker-pool.spec.ts`, using golden fixtures in
`public/test-fixtures/`. If you edit `dxt.js`, that test fails — which is the
point.
