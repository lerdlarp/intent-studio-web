# Progress

Update after every task: tick it, add one line of evidence (tests, counts, screenshot path), note open questions.

## Phase 0 — Bootstrap
- [x] Workspace, tooling, CI — 1432c7b; gate green
- [x] handoff/ copied (minus C# reference — clean room), CLAUDE.md installed
- [x] Forbidden-string CI check — scripts/check-forbidden.mjs, verified failing on a planted hit
- [x] core/model.ts types + zod schemas — c369bf8
- [x] Demo rooms ported — bit-identical with golden room (toStrictEqual)

## Phase 1 — Core domain port
- [x] geometry, units, format (C# number formats, roundHalfEven), hash (stableId) — c369bf8, 270 tests
- [x] defaults — f447704; golden spaceClass/wallNames/clusters/labels/targets/reasons exact
- [x] workplane — f447704; golden planes exact
- [x] products, ranker (no catalog) — f447704; 41 packages field-for-field
- [x] suggestions — 0e7e778; golden seeds exact, all rooms
- [x] estimate, zones — 4cfa05b; golden estimates/probes/power max rel err 2.2e-16; estimateAll ≈2 ms
- [x] solver — golden solved exact all rooms (counts, coords 1e-6, traces verbatim, estimates, power); deterministic; Office solveAll 82–100 ms (<150)
- [x] interpreter, fallback AI, AI codecs — 257e120; 20 interpret phrases + all fallbackAdvice exact
- [x] heatscale, heatmap — bc6d563; 35 tests (no golden; spec-derived)
- [x] Golden parity (handoff/golden) green: Office, Cafeteria, Lobby, DataHall, misc — 830 core tests
- Skipped reference tests (with reason): external-catalog ranker cases (adapted to uploaded products, see ranker.md); designer-link solver/zone request tests (excluded feature).

## Phase 2 — Server ‖ Scene import ‖ Web shell
- [x] Server routes, storage, AI fallbacks — apps/server: 37 tests (14 CRUD/upload/design, 23 AI incl. fake-model paths), no network; core draft-store.ts +7 tests. SQLite via better-sqlite3 (raw SQL, no drizzle yet)
- [ ] Scene loaders + room extraction + classification
- [x] Web shell, store, import + room confirmation — apps/web: zustand store (undo coalescing, solve → estimate → autosave/409 reload, seed suggestions, advise with designer-edits-win), shell + minimal inspector, import flow wired to packages/scene (classify, manual fallback); 14 web tests; e2e smoke green (e2e/tests/smoke.spec.ts); docs/screenshots/phase2-shell.png. Phase 2 gate GLB import → confirm → reload now automated in e2e/tests/plan.spec.ts.

## Phase 3 — Plan, inspector, 3D
- [x] Plan canvas + paint tools — features/plan (canvas, DPR, pan/zoom/fit, tools V/1–8, wash/area/point painting, fixture drag → pin, ✓/↓/↑ glyphs, heatmap overlay via zoneShape+samples+rasterize); store actions paintIntent/moveFixture/releaseHandTuned/setBehavior/setTarget/resetTarget/setPlane/setLabel/setProduct/describe/select/setTool/setOverlay; web 57 tests; e2e/tests/plan.spec.ts 4 green (incl. Phase 2 GLB import gate); docs/screenshots/phase3-plan.png
- [x] Inspector — features/inspector (selected intent expands: label, target min/avg/max in display units + reset to suggested, plane kind/height + desk/counter/bar/floor presets, product switcher from core rank grouped Project products / Generic with reasons, density "Fewer, brighter ↔ More, softer", pattern, fixed quantity (+ shortfall hint for keep-dim zones), CCT, mounting height, keep-dim margin, wall offset/aim, release hand-tuned, trace); plan polish (see-through fixtures over heat, label collision pass, heat α 0.75); 3D Focus follows the store selection; web 71 tests; e2e/tests/inspector.spec.ts 3 green (8 total); docs/screenshots/phase3-inspector.png, phase3-plan.png re-taken
- [ ] 3D view
- [x] Describe box — /api/ai/interpret, offline interpreter fallback, untrusted rows re-checked (indices, fixtures, ids, duplicates by intentKey)

## Phase 4 — AI integration
- [x] advise / propose / CCT — core cct.ts (defaultCct table per space class × kind, defaultBeam, applyAdviceWithCct, withDefaultCct; 36 tests); server AI tasks split into apps/server/src/ai/tasks.ts (route + eval share them), propose carries per-intent CCT (agent value in the set, else default) + "Agent: …" rationale; store: default CCT on accept/paint/describe (cctSuggested), suggestDesign (replaces only open suggestions, source Agent/Rules, rationale view state, offline → core seed), advise audit (one test per field: label/target/plane/cct), lastIssue banner wording per AI_ISSUES kind; inspector "Suggest a design", source tag, rationale, CCT "suggested"/"set by you"; web 92 tests, server 50; e2e/tests/suggest.spec.ts green (9 total). classify during room confirmation was already wired in Phase 2.
- [x] Gate (rules mode) — with no API key every flow works (e2e suggest/inspector/plan/phase5); `pnpm eval` 1286 checks, 0 failures in rules mode. Live-key eval not run yet (open).
- [x] Suggestion source + agent rationale persist with the saved design: optional draft field `suggestions: { source, rationale }` (core `toDraftDocument(intents, suggestions)` / `fitDraftSuggestions`; rationale kept only for open suggestion ids, ≤ 400 chars); `fitDraft` untouched, old documents load unchanged (core +3 tests, server +1, web +1 reload test).
- [x] Eval script + results — `pnpm eval` (scripts/eval/run.ts + lib.ts): 4 demo + 3 imported-style rooms (classroom, corridor, retail via scene assembleRoom) × advise / interpret (5 phrases) / classify / propose through the AI runner directly; 1286 checks, 0 failures in fallback mode; live path tested with the fake client (apps/server/test/eval.test.ts). Results in scripts/eval/results/<timestamp>/ (gitignored).

## Phase 5 — Calculation, IES, preview, export
- [x] Calc worker + heatmaps + ledger — core calc.ts (10 tests) in apps/web/src/workers (cancellable by terminate, ≤ ~100 progress events; inline fallback without Worker); store `calculate` / `cancelCalculation`, `calcResult` / `calcRunning` / `calcProgress` / `calcError` / `calcMs`, `calcStale` = design revision > calc revision, `design.calculation = toSnapshot(…)` (carried across edits with its own revision), `freshCalc(state)`; <Ledger> mounted under the plan (collapsible "Results (full calculation)"); plan heatmap (`planHeatFromCalc`) and 3D heat (`calcDesignHeat`) paint the full-calc intent-zone grids while the calc is fresh, quick estimate otherwise; legend/3D note say "Estimate (point-by-point, simplified inter-reflection)". Timings: node calculate Office 2 ms / Cafeteria 3 ms / Lobby 2 ms / Data hall 3 ms; browser worker (Cafeteria = largest: 1,536 ft², 1,812 points, 51 fixtures) 133–172 ms store wall-clock incl. worker start, 253–283 ms click → rows (gate < 2 s). e2e/tests/phase5.spec.ts "Calculate → ledger rows…" (rows with avg/min/max/U/target/status, stale after a density edit, Recalculate clears it). docs/screenshots/phase5-calc.png
- [x] IES upload + IES-based estimate — core ies.ts (19 tests) + estimate IES path (6) + server IES parsing (5); fixture coverage: all 8 files in packages/core/test/fixtures/ies parsed in core tests (downlight, lambert, washer, uplight also through estimate/calc; typeb refused), downlight-1995 through the browser. Product library: <Library> on the project screen and as a dialog from the inspector ("Manage project products…"); store `projectProducts` loaded per project (`StudioApi.listProducts`); the inspector ranks against `productCatalog(state)`; every uploaded (non-packaged) product is always listed under Project products. e2e: upload downlight-1995.ies → choose it for "Desk cluster A task" → 1 → 2 fixtures, estimate 35.5 → 55.9 fc avg (typeb-2002.ies refused with the parser reason).
- [x] Lit preview — room3d lit preview (litPreview.ts, scene.ts); e2e toggles on/off/on + exposure with no console or page errors.
- [x] Exports — core export/* (lights, kelvin, schedule; 13 tests), web JSON / CSV / PNG / PDF / GLB; `peakCandela` now uses core `iesPeakCandela` (table peak × fixture lumens / table lumens; IES product test with downlight-1995). e2e downloads JSON (schemaVersion, intents, calculation null), CSV (header + rows) and GLB via Playwright download events; the GLB re-loads with three.js GLTFLoader in Node: 20 KHR_lights_punctual lights declared = 20 three.js lights (Office, 150 kB).
- Gate: `pnpm -r typecheck && pnpm -r test && pnpm lint && pnpm check:forbidden && pnpm --filter web build && pnpm e2e && pnpm eval` green — core 929, scene 117, server 51, web 110, e2e 13, eval 1286 checks / 0 failures (rules mode).

## Phase 6 — Hardening
- [x] Performance — browser main-thread solveAll (median/max of 7, Chromium, e2e/tests/perf.spec.ts): Office 48–53 / 53–59 ms, Cafeteria 39–44 / 43–46, Lobby 23–26 / 26–29, Data hall 25–41 / 29–51 ms (> 50 ms gate hit) → solve + quick estimate moved to workers/solve.worker.ts via pipeline.ts `solveRequest` / `runSolveRequest` / `adoptSolved` (settled packages cross the boundary explicitly: `carried` in, `packages` out); provisional design + `solving` state (header "Solving…", aria-live), client coalesces (1 running + latest waiting), store applies only the latest revision; saves / flush / calculate / advice wait for the pending solve; inline (synchronous) path unchanged without Worker (all store tests). Density drag (10 edits, Cafeteria): before 4 long tasks (longest 59 ms, 227 ms total), settled 556 ms; after 0 long tasks, settled 188–216 ms. Worker crash → notice + inline fallback (solver and calc).
- [x] Large scenes — scene `buildDisplayMesh` (drop meshes < 0.3 % of scene diagonal, water-filled triangle cap 500k with even striding, merge per material, position-only) for the 3D imported-mesh context only; extraction always on the full mesh. Import shows "Step k of 4" progress and a > 50 MB warning. Fixture `addClutter` (≈297k sculpture triangles + 1,500 tiny parts, 8.6 MB GLB): Node load 80–90 ms, extract ≈1.4 s, display mesh ≈70 ms; same room as without clutter (outline, walls, ceiling, objects + 2 sculptures); browser import (file pick → confirm form) ≈2.5 s, mesh context ≈0.8–1 s. Extraction still runs on the main thread (open).
- [x] Errors — readable request errors (network / 5xx / 401) in a banner with Retry (`retryLast`); autosave failure keeps the design, "Not saved" + "Retry now", backoff 2/5/15/30 s; unreadable scene → clear message + Try again + manual outline; per-panel error boundaries (plan / 3D / results / inspector) with "Reload panel"; bearer token: `api/auth.ts` authFetch (header when stored, 401 → "Access token" dialog, refused token re-prompts, localStorage with memory fallback), e2e project `auth` with its own API_TOKEN server.
- [x] Accessibility — shared focus-trapping `<Dialog>` (library, access token; Esc closes, focus returns), keyboard painting for every tool (`KeyboardPaint`), plan text alternative (`PlanSummary`, canvas aria-describedby), aria-live solving / save / status, visible focus rings, glyph / accent colours ≥ 4.5:1 on every background in both themes (styles/contrast.test.ts). axe (@axe-core/playwright 4.14.0) on home, project, room (suggestions, accepted, library dialog, 3D): 0 violations.
- [x] Layout — room screen columns start at the top and scroll independently (page does not scroll ≥ 900 px); docs/screenshots/phase6-room.png.
- Gate: typecheck, test (core 929, scene 123, server 63, web 131), lint, check:forbidden, web build, e2e 22 (20 chromium + 2 auth) green.
- [x] Deployment + docs (2026-11-05): server `STATIC_DIR` (static + SPA fallback, apps/server/src/static.ts), `API_TOKEN` bearer auth (auth.ts, constant-time, /api/health open), request log lines without bodies, graceful SIGTERM/SIGINT; tsx moved to server dependencies (runtime uses it); Dockerfile / .dockerignore / docker-compose.yml; CI jobs check (+web build), eval (rules mode), e2e (playwright install in CI only), docker (build + smoke, no push); README, docs/{user-guide,architecture,ai}.md; core zones.ts now imports wallFor/wallName (behaviour identical, core 929 + golden green). Docker daemon unavailable in the dev sandbox: image not built here; build steps reproduced locally (prod-only install with native better-sqlite3 build, web build, server with STATIC_DIR + API_TOKEN). Web client bearer token: done (see Errors above).

## Decisions / open questions
- Solver timing test has ~50% headroom; may flake on slow CI — revisit in Phase 6 (worker) if so.
- Open Q7: should inspector show Over for average-only targets > 1.3× average? (currently test-helper only)
- estimate.ts takes a ProductResolver; callers pass products.productOf for reference behaviour.

- Plan decisions (Phase 3): moveFixture pins the fixture and sets handTuned (solveAll then keeps the intent as is); releaseHandTuned clears handTuned AND unpins all its fixtures; resetTarget = core defaultTarget then re-advise; a painted wall wash uses seed's washRun (so the east wall in Office is labelled "Screen wash"); painted/described intents are advised like accepted suggestions; after a successful paint the tool returns to Select.
- Hand-tuned intents keep their settled lumen package across reloads: when an intent becomes hand-tuned with no product choice, moveFixture stores the settled package as its product choice (agentPicked true, reason "Kept from the layout you hand-tuned"); releaseHandTuned clears that choice. Core unchanged.
- Office ambient sits at its fewest fixtures with every volumetric package (10 fixtures, 1500–5000 lm), so a package switch there does not change the count; the accent (450 lm → 2 fixtures) does.

### Clean-room decisions (lead, 2026-11-04)
- Spec team (separate agents) read the original C# outside the repo and wrote handoff/spec/*.md; implementers read only PLAN, spec, golden. See handoff/CLEANROOM.md.
- Prompt wrapper: `<host-guidance kind="…">…</host-guidance>` for host JSON (compact), `<designer-text>…</designer-text>` for untrusted text.
- lastIssue offline wording: "The agent is offline — using rules".
- advise sends the first 10 intents; the rest keep fallback advice.
- New model flag `targetEdited` (designer-typed target/reason) — advice never overwrites it.
- Lenient JSON reader keeps the FIRST duplicate key (reference behaviour) — needs a custom reader, not JSON.parse alone.
- Interpreter keeps the reference "." sentence split ("40.5 fc" is lost) for parity; candidate fix after Phase 1.
- Inspector status rule (✓/↓/↑): proposal in products.md, adopted pending confirmation.
- Demo project + stableId (pure-TS MD5, .NET GUID byte order) ship in core.
- Plane kind: string enum in TS; golden loader maps 0/1/2.
- Regex `\b`: use Unicode lookaround boundaries (`u` flag) per defaults.md.
- Number formatting (`0.#`, `#,0`): spec is from .NET knowledge, unverified — golden traces are the arbiter.

### Phase 4 decisions
- New optional model flag `cctSuggested` on LightingIntent (true = the cct came from the rules or the agent; absent/false with a cct = the designer chose it). Advice may replace only a suggested cct (`applyAdviceWithCct`); core `applyAdvice` is unchanged. Choosing "Automatic" in the inspector restores the suggested default.
- Agent rationale for proposals is view state (`rationale` in the store): the solver rewrites suggestion traces and traces are not saved.
- The rules fallback for "Suggest a design" is rebuilt locally from core `seed` (identical to the server fallback) so its own trace is kept.
- Forbidden terms moved to scripts/forbidden-terms.mjs (shared by check-forbidden.mjs and the eval).
- Beam preference (`defaultBeam`) is still not consumed: the core ranker already scores beam (accent ≤ 40°, downlight beam vs mount height), so a second preference in the web's product options would either duplicate or contradict it and change which option is "best fit" against core rank. Left for a spec decision (QUESTIONS.md candidate) rather than a web-side override.

### Phase 5 decisions (integration, 2026-11-05)
- Demo catalogue: core `asProject()` (41 demo packages) is offered only in the "Demo rooms" project (after its uploaded products); every other project ranks against its uploaded products only (empty library → generic stand-ins). The inspector e2e for a non-demo project now expects no "Project products" group.
- `calcStale` is false until a calculation exists; a cancelled run keeps the previous result; leaving the room cancels and clears it. The calc snapshot is not saved (drafts never persist it) and the design JSON export writes `calculation: null`.
- Full-calc heat covers intent zones only in plan and 3D (surfaces are in the ledger).
- vite `optimizeDeps.include` lists the lazily imported three.js addons and jspdf: the dev server otherwise discovered GLTFExporter on first export, re-optimized and reloaded the page (the open room was lost).
- apps/server/test/eval.test.ts flake: not reproduced (20× file runs, 300 in-process live+fallback eval runs, 6–8 full server suites at 4×–24× CPU oversubscription, all green). Ruled out: vitest's 5 s timeout (runEval never yields to the macrotask queue, so the timer cannot fire — an 8.9 s run under load passed), budget clock (limit 1e6), shared temp dirs (mkdtemp per test, in-memory DB). The only nondeterminism is random 32-bit intent ids (collision ≈ 1e-7 per run; forcing a 256-id space reproduces "cct changed"/"reuses a designer intent id" failures, so that is the failure signature to look for). Most likely cause of the single failure: the file imports the whole core barrel + scene from source while two other engineers were writing core/src/{ies,calc,export} in the same tree. No code change; revisit if it recurs with a message.

### Open issues (Phase 5)
- No live-key eval run yet (only the fake model and rules mode).
- IES orientation: the 0° horizontal plane is assumed to lie along the fixture's orientation axis (no per-file rotation UI).
- Linear fixtures are a single light in the lit preview and the glTF (no array along the length).
- PDF export is a single page (plan + schedule).
- Existing (pre-design) fixtures get no lights in the preview / glTF.
- The inspector reason for a designer-chosen uploaded product that is also the ranker's best reads as the ranker's reason, not "Your choice".


## Design UX cleanup (2026-11-05)
- Reviewed the live app with a GPT-6.1 Terra computer-use agent and the existing phase screenshots. Selection details were below suggestions; products required opening a deeply nested editor; the canvas repeated instructions, labels and status information.
- Moved Undo/Redo beside document navigation, introduced a compact vertical tool rail with accessible names and shortcut tooltips, and placed selection and view commands above the canvas. Labels show the selected zone by default; an explicit Labels toggle restores all zone labels. Controls, Describe lighting, Workplane, room facts and Results expand on demand. Calculate stays in the workspace header when Results is collapsed, including when a notice is visible.
- The inspector prioritizes the selected zone ahead of suggestions and puts the product preview/choice before other fields. Uploaded IES products and built-in options retain the existing product-ranking and selection rules. The project library is reachable without selecting a zone. Product provenance and lumen/watt/beam values are visible.
- Fixture deletion uses the existing undo/save/solve lifecycle and persists even for an empty hand-tuned zone. Zone merge uses a true polygon union (polygon-clipping), requires matching intent settings, previews the resulting outline, preserves fixtures and deduplicates overlapping positions. Grid snapping follows the solver's grid convention, shares one helper between drag preview and drop, and supports free placement when disabled.
- Added browser regressions for product visibility, last-fixture deletion + undo/redo/reload, merge preview/cancel/apply/undo, snap/free placement and canvas Delete. Windows test file-URL conversion and E2E data reset were made portable to run the gates on this machine. Existing ledger refactor was preserved.
- Validation: production web build, workspace typechecks/lint, forbidden-term check and diff check passed. Browser E2E: 26/26, including accessibility (zero violations), IES, exports, 3D, import, autosave/recovery and the new UX actions. Unit suites: web 134/134, server 63/63, scene 123/123, core 930/931; only the existing golden solver timing assertion failed (292.6 ms versus 150 ms). Functional golden parity passed; timing threshold was not changed. Final UI captures: docs/screenshots/ux-room.png and ux-selected.png. The running dev web/API endpoints both returned HTTP 200.


## Right-panel UX refinement (2026-11-05)
- Independent GPT-6.1 Terra agents reviewed the prior captures and live app using browser computer use. Final live checks passed in Chrome dark theme at 1280x800 and 1440x900: navigation, disclosures, product/library access, legible controls and no horizontal clipping. The native popup itself was outside browser screenshot capture, so browser tests verified real ArrowDown/Enter product selection and ArrowUp/Enter restoration instead.
- Replaced nested expanding zone cards with a compact overview and a focused editor; the sticky zone selector and Back to Zones action make other zones reachable without scrolling through the current editor. Removed the competing library/room header in editing mode.
- The product card itself is the native product selector, with one name/source/output summary and Change cue. Color temperature is adjacent; the average target, quantity, pattern and density remain primary; limits, placement and calculation-plane settings use disclosures. Manual layout regeneration now sits beside the layout controls.
- Replaced cryptic estimate strings with labelled Average/Minimum/Maximum. Inspector feedback uses existing targetMeets semantics (point minimum, average floor and average ceiling); absent criteria give neutral No target set. Core solver/target policies were not changed. Added focused regression cases for minimum failure, neutral empty targets and inclusive tolerances.
- Validation: web unit tests 138/138; browser tests 28/28, including new overview/detail navigation, product-card keyboard operation, validation/persistence and accessibility (zero violations). Screenshot artifacts: panel-overview.png, panel-selected.png, panel-office.png. Source/CSS and test changes are limited to the panel and its affected browser checks; prior work is preserved.

## Plan panel cleanup (2026-11-06)
- Removed the "Design" panel title (section keeps an accessible name) and the plan's "Selected intent" dropdown, which duplicated the inspector's zone list/"Zone to edit". The selection summary (zone name, fixture count, fixture picker, hand-tuned/pinned tags, remove/merge actions) now sits in the toolbar row beside Controls, fixed at one line so selecting mid-drag never shifts the canvas.
- Room dimensions and cursor readout moved into the canvas's bottom-right corner; "Plan as text" and "Describe lighting" share one footer row.
- E2E selection steps now use the inspector (zone row / Zone to edit / Back to zones). Validation: web 139/139, server 63/63, lint, typecheck, browser E2E 28/28 (axe 0 violations). Core golden solver timing assertion failed once under load (220.9 ms vs 150 ms) and passed on rerun; no core changes.

## Room screen redesign, direction B (2026-11-06)
- Four critique agents (lighting designer, interaction designer, first-time user, product workflow) → handoff/UI-REDESIGN.md. Designer decisions: CCT belongs to the luminaire type (zone only suggests); LLF per type agreed (spec question 10, read-only 0.85 until amended).
- Floating zone card on the plan (features/zone/ZoneCard.tsx) beside the selected zone: plain-language status + avg/min vs target (estimate), luminaire with type tag and CCT-suggestion actions ("Use on B" / "New type"), light-level presets per kind + average field, fixture count Auto / − n +. Everything else (rename, limits, plane, pattern, density, placement, why, delete) under "More settings", which stays open for the session and shows a dot when hidden settings differ from automatic.
- Right panel is now always the zone list (estimate / target + visible status text, selected row highlighted) + suggestions; suggestions also get accept/dismiss pins on their outlines (pointer shortcut; the list is the accessible path).
- Luminaire schedule dock under the plan (features/schedule): types derived by `fixtureTypes()` (product key + CCT, tags A, B, C in design order; Vitest), beam glyph, luminaire select and CCT select that apply to every zone of the type, lumens, watts, LLF, qty, zone chips, room W and W/ft² (estimate). "Add IES file" replaced the Products button and per-zone Import IES; Results toggle lives in the dock.
- Header now holds Calculate (opens Results under the plan when a run starts; Cancel while running) and a 2D | Split | 3D view switch (store `viewMode`; 3D alone hides the plan and its zone card). Browser check added in design-ux.spec.
- Not done yet: type swaps are one undo step per zone (no batched undo); on-canvas level chips; persisted/editable type tags; per-type LLF.
- Validation: typecheck, lint, web 151/151, server 63/63, E2E 28/28 (axe 0 violations). Two E2E runs under parallel load each showed one different timing failure (smoke, drag) that passed on rerun and standalone ×3.

## Room screen usability pass (2026-11-08)
- Feedback: sidebar still cluttered, wall zones hard to see/click, labels overlap on room-sized zones, zone popup needs scrolling and too many decisions; not slick.
- Room screen fits the window: no page scroll at 1440×900 or 800×600. Plan flexes (canvas absolutely positioned in its surface); tool rail drops labels under 760 px height; the luminaire schedule starts collapsed as one line of type chips (A ×9, B ×5…) with totals.
- Sidebar (264 px): one 34 px row per zone — swatch, name, "avg / target fc", status glyph (full sentence for screen readers and tooltip); compact suggestions with ✓ / ✕; footer with area, W, W/ft² and the estimate disclaimer. Room details disclosure removed.
- Zone card never scrolls: plain-language status ("Some spots too dark") with a level bar (target band, goal, estimated min and avg), Level presets + − average + stepper, luminaire select with type tag and spec line, Count Auto / − n +. Settings swap in place with tabs Target · Layout · Plane · Details (compact status line stays visible). Esc goes back / closes. Pop-in animation (reduced-motion respected).
- Plan: wall runs drawn as a 1.5 ft band inside the wall and clickable across it (WALL_BAND_FT); zones covering > 50 % of the room label their bottom-left corner; wall labels sit just inside their band; suggestion pins are a small ✓ / ✕ pair above the suggestion (name in tooltip); hovering a zone row or a zone on the plan highlights it in both (store hoverIntentId).
- Results is a drawer over the bottom of the plan. It and the zone card are mutually exclusive (store resultsOpen; selecting an accepted zone closes Results, opening Results clears the selection), so neither covers the other.
- Validation: typecheck, lint, web 152/152, server 63/63, E2E 28/28 (axe 0 violations). New unit cases: wall-band hit, Results vs selection.
- Deleting zones (2026-11-08): trash in the zone card header ("Delete this zone"), a trash on each sidebar row (shown on hover / keyboard focus, overlaying the status glyph so names keep their width; always shown on touch), Delete / Backspace on a focused row, and Delete on the plan with a zone selected and no fixture. Every delete shows a toast "Deleted “…” · Undo" (8 s, paused while hovered or focused). After a pointer delete the row that slides under the cursor hides its trash until the pointer leaves it (no accidental double delete). Store: `toast`, `dismissToast`; `removeIntent` clears selection/hover. Tests: web 153/153, E2E 29/29 (new delete + undo test).

## Room screen overhaul: intent-first steps (2026-11-26, branch ui-overhaul)
- Ask: rethink the room UI and flow; specify intent per room with room for extra zones; no bottom AI text box; demo rooms get a hard-coded intent; one whole-room calculation over every zone and luminaire type, each zone at its own height, overlaid correctly.
- Flow: a stepper in the header (Intent · Zones · Luminaires · Check; Room was merged into Intent) over a full-bleed plan, one floating step panel, and a view pill (Plan / Split / 3D, Heat). A room opens on Intent until it has accepted zones. Leaving Intent applies the room intent once (one undo step).
- Intent step: one editable sentence ("This is a … for … Keep it … at about … measured at …") plus the zones it starts with. Providers in order: demo (hard-coded DEMO_INTENTS) → agent (server `brief` task, rules fallback with no key) → rules; every answer is parsed with zod against the rules draft.
- Zones step: zone list with a sentence card per zone (level presets, average, luminaire, Auto/−/+ count, fix chips), More settings tabs, add-zone kinds, suggestions with Add / Skip / Accept all / Suggest more. Luminaires: one row per type with swap-everywhere and CCT. Check: verdict, one table for the whole room (avg, min, target, status), worst zone, Calculate.
- Core: `roomResult` (room lumen method per zone elevation over every type; point grid replaces it when fresh; quick estimate for walls/ceilings) and `overlayOrder`; web `roomPlanHeat` draws every zone on one scale in elevation order. Open questions 13–19 in spec/QUESTIONS.md.
- Plan keeps fixture select / move / pin / remove, merge and snap in a floating bar; the old top bar, tool rail, inspector column, results drawer and describe box are gone.
- Validation: typecheck, lint, forbidden check, core 966, server 68, scene 123, web 172. E2E specs rewritten for the step flow but not run in this environment (no Playwright browser); CI runs them.
- Follow-up (LJ): the selected zone is now three labelled parts (1 Target: level presets + average; 2 Luminaire: type tag, product, lm/W/beam line; 3 Count: Auto + stepper), then the estimate, fixes and footer. Mockup: project files `intent-studio-redesign/zone-panel/`.
- Follow-up (LJ): plan and 3D heat share one room scale and source (`roomHeatScale` in plan/heat.ts, passed to `designHeat` / `calcDesignHeat`); the 3D note shows the range. Unit test checks equal scales and equal pixels.
- Follow-up (LJ): Cafeteria demo, the menu wall wash no longer sits on the servery counter zone (QUESTIONS 20).
- Follow-up (LJ): every step panel now uses the same numbered, labelled parts (`steps/Section.tsx`): Intent (1 Room, 2 Base light, 3 Zones; the editable sentence is replaced by labelled fields), the zone's More settings tabs (card-style fieldsets: Count and spacing, Placement, Measuring plane, Name, Colour and luminaire, Why this layout), Luminaires (1 Types, 2 Library, 3 Totals) and Check (1 Result, 2 Zones, 3 Needs attention). Mockups: project files `intent-studio-redesign/step-sections/`.
- Follow-up (LJ): the Zones step has one "Zones" heading (the step title); the list above the zones shows "N in this room" and Add. An open zone shows its name once. The open row is the title (name, then kind · measured at …), with the close button beside it; the separate header under the row is gone. The Name tab's field label is screen-reader only under its section title, and the Check result no longer repeats the method beside its title.
- Follow-up (LJ): Room and Intent are one step. Intent's first part, Room, opens with the imported room in one line (name, size, area, ceiling, objects) above Room type and Purpose; RoomStep.tsx is gone and the stepper has four steps.
- Follow-up (LJ): declutter pass (critics + judge; list in the task notes `critiques/judge.md`). Step parts are flat (plain title, one hairline between parts; no number badges or boxes) and most section hints are gone. Intent: colour and measuring height fold under the light level. Zones: no brief line, no meter in the open row, Count has no Auto button (a "Back to auto" link once you step it; the shortfall note and a "Manual layout · n pinned / Regenerate layout" line live under it, testid `hand-tuned`). More settings is one scroll (Light level, Count and spacing, Placement folded, Measuring plane, Name, Colour and luminaire, Why this layout); the second Quantity field is gone. Luminaires: the library link sits under Types; Used in is plain text; no light loss row. Check: the worst zone sits under the verdict; lm / quick values are in the Avg cell's tooltip; the light loss factor is in "How this is calculated". Plan: no cursor readout or suggestion pins; the heat legend is one line. 3D: heat follows the plan's heat toggle; Ceiling, Lit preview and Imported mesh sit behind Display. Export lists PDF first. Dead code removed (floating ZoneCard, IntentEditor, Inspector column, DescribeBox, Ledger, ScheduleDock). Mockups: project files `intent-studio-redesign/cleanup/`.
- Follow-up (LJ): dark mode on one set of tokens. New surface tokens in both themes (`--canvas`, `--hover`, `--control`, `--control-line`, `--field`, `--strong-bg`/`--strong-ink`, `--shadow-soft`/`--shadow-strong`, `--scrim`); in dark the plan is the darkest layer, floating panels one step lighter, buttons one more, and depth comes from surface lightness rather than shadows. Type tags and toasts are muted chips instead of inverted white; under-target glyphs use `--under` (the undefined `--warn` is gone); hover lightens in dark; the export menu is a panel like the other popovers; native checkboxes and ranges take `accent-color`. The plan redraws when the system theme flips, and PNG/PDF exports redraw the plan on the light palette (`setPlanPrintRenderer`), so a dark-mode export still prints dark on white. Light mode is unchanged apart from shadow strength and the export menu's background. Guards: contrast.test.ts (every light colour token has a dark value; canvas < panel < control; no hard-coded colours in any stylesheet), plan/palette.test.ts (print palette = light tokens), e2e dark.spec.ts (computed surfaces, white export corner; screenshots uploaded as the `dark-theme-screens` CI artifact). Mockup: project files `intent-studio-redesign/dark/`.
- Follow-up (LJ): the open zone is a target slider over one luminaire line. The slider (`TargetSlider`) is logarithmic (half the softest preset to 1.5× the brightest), shades the target band, marks the estimated average and is captioned with the level word; every kind's three presets are now named Soft, Comfortable and Bright. Arrow keys move one step of light. Under it, `FixtureLine` reads "[A] 8 × 2x4 troffer"; with an automatic count the layout re-solves as the slider moves, so the count follows ("Count follows the target."), and a hand-tuned layout says the count stays put until it is regenerated. More settings now opens with today's quick controls: Light level (presets, Average, Limits), Luminaire (type tag, product, spec line, colour temperature), Count and spacing (the stepper first), then Placement, Measuring plane, Name and Why this layout. Tests: zone/slider.test.ts, render.test.ts, e2e inspector-panel "dragging the target…". Mockup: project files `intent-studio-redesign/zone-slider/`.
- Follow-up (LJ): clicking a zone or a suggested zone on the plan pops its actions beside its name (`plan/ZoneActions.tsx`, replacing the bottom selection bar). A suggestion shows "Suggested", Add zone and Delete; a zone shows Snap, the fixture picker, Merge when it applies and Delete (Remove fixture once a fixture is picked), plus Edit from the Luminaires or Check step, which opens it on Zones. The pop-up sits right of the label, flips left near the edge and drops below when neither side fits (`popPosition`, unit-tested); it hides while drawing, dragging or panning, and Escape on the plan clears the selection. `drawPlan` now returns the selected label's placed box, and a selected suggestion gets a label. Tests: plan/zoneActions.test.ts, e2e plan.spec "clicking a zone on the plan pops its actions…". Mockup: project files `intent-studio-redesign/zone-actions/`.
- Zone review round 1: the open zone leads with its estimate and its fixes (first fix primary, the failing number
  coloured); More settings unfolds under the zone (Name, Target three-up, Luminaire, Layout with placement and snap,
  then folded Measuring plane and Solver notes) and counts what the designer changed; Delete zone is a quiet last row.
  Suggestions open to show what they add and why, with Add zone / Dismiss in the list and on the plan; adding opens the
  zone, dismissing shows an Undo toast. Plan pop-up: Snap to grid shows its on state; fixture picker reads "Fixture: …".
- Zone review round 2: with More settings open the quick Target and Luminaires parts step aside (the slider leads the
  settings' Target; the count, shortfall and manual-layout lines show once), the estimate sticks to the top while
  tuning, "n changed" shows open or closed, Fewer settings also closes from the bottom, one label column with a Count
  label, suggestions say Add zone / Add all and an open one says what it adds, plan Snap is a tinted toggle, a zone
  that opens scrolls into view.
- Zone review round 3: settings open with Target first (the slider stays where it was), then Luminaire, Layout and
  Name; the bottom Fewer settings keeps focus and the zone in view; a suggestion picked on the plan scrolls into view;
  the plan pop-up offers Regenerate layout after hand edits; the Count row wraps; the luminaire's name leads its spec
  line; the pinned status names its zone.
- Zone review round 4: a keep-dim zone's settings show only its cap ("Keep below") under "Keep it below …"; the
  count says "set by you"; the level word in settings sits under its section title; the plan's Regenerate layout hides
  while a single fixture is picked and says it drops hand moves. Round 4 reviews found only this one real problem.

## Room screen v2: plan only, stripped down (2026-11-28, branch ux-simplify-pass2)
- [x] LJ's second simplification pass (mockups: project files `intent-studio-redesign/pass2/hifi-v2/`). The room screen is
  the plan (or 3D) full-bleed, one floating group top right (`plan/PlanTools.tsx`: + Zone, Heat, 3D) and one bottom bar
  (`bar/BottomBar.tsx`): the prompt, the verdict ("N of M zones on target", fixtures · W · W/ft² · estimate; the room
  size while nothing is accepted), Discard/Keep while a proposal is open, and a Table toggle that grows the bar into
  the room table. No stepper, step panel, view pill, zone pop-up, selection bar or start splash.
- [x] Prompt and proposal: `proposeFromPrompt(text)` turns a prompt (or an empty prompt on an empty room) into open
  suggestions only (brief drafted demo → agent → rules, every AI path with its fallback); `keepProposal()` and
  `discardProposal()` are one undo step each; `selectHasProposal` in `proposal/selectors.ts`. A never-saved room, demo
  rooms included, opens empty (`demoProposalOnOpen` dependency, default false); a saved proposal survives a reload.
- [x] Zone card (`zone/ZoneCard.tsx`) under the zone's label: name and kind, target stepper (one step of light), the
  estimate, the luminaire line, and when it misses "Short by X" with the first fix. Delete/Backspace removes the zone
  with the Undo toast. New-zone card (`zone/NewZoneCard.tsx`) after a draw: name, kind guessed from the name
  (`guessKind`), target; adding is one undo step (`paintIntent(kind, target, { label, target })`). Proposed zones show
  a "Proposal" tag on the plan; the heat legend is one line under PlanTools.
- [x] Room table (`table/RoomTable.tsx`): one row per accepted zone (zone, target, estimate with short/over, luminaire,
  qty, watts) with totals; rows select zones and follow the plan selection (`select()` no longer closes the table).
  The luminaire cell opens `LuminairePicker` (productOptions order, generic last, Upload an IES file opens the Library
  dialog). The picker shows no resulting estimate: none is available without running the solver.
- [x] Removed: `features/steps/*` (fixes moved to `zone/fixes.ts`), `plan/ZoneActions.tsx`, `plan/SelectionBar.tsx`,
  `zone/ZonePanel.tsx`, `inspector/Inspector.tsx`, `IntentEditor.tsx`, `fields.tsx`, `hints.ts`, `state/inputs.ts`.
  The plan as text (`PlanSummary`) stays, visually hidden until keyboard focus reaches it.
- Evidence: typecheck and lint clean; unit tests core 968, scene 123, server 68, web 269, e2e unit 1; check:forbidden
  ok. e2e specs rewritten for v2 (new `v2-flow.spec.ts`, `zone-card.spec.ts`; design-ux, inspector and
  inspector-panel removed) and type-checked, but not run: the build machine could not download Playwright's browser.
- Open: run `pnpm e2e` on a machine with Chromium; the store still carries the unused `step` state; docs screenshots
  ux-*.png and panel-*.png are no longer produced.
- [x] Follow-up (LJ): a demo room opens with a default prompt prefilled from its brief ("Open office for focused desk
  work, from the built-in rules"); Propose on it, unedited, proposes the rules-based zones (the demo draft over the core
  seed, nothing interpreted on top); edited text is proposed as typed (`proposal/defaultPrompt.ts`, tests; smoke.spec
  now proposes the default).
- [x] Follow-up (LJ, screenshot): a proposed zone's card no longer spills past its edge (one `minmax(0, 1fr)` column,
  the luminaire line wraps); its estimate reads "Once added" instead of a never-ending "Estimating…" (suggestions are
  not estimated until added); proposed zones' plan labels drop the "…" estimating glyph. Test: zone/cards.test.ts.
- [x] Follow-up (LJ, three asks):
  - Wall zones in 3D: a click picks the zone under the pointer (a wall zone on its wall, a floor zone under it; walls
    hide what is behind them) and opens its zone card, docked; the selected patch stands out. With + Zone on in 3D, a
    drag across one wall draws a wall zone (span along it, band up it; a click makes a 4 ft span, a flat drag the
    2 to 8 ft band) and the new-zone card offers the wall kinds: wall wash, task (a whiteboard, a display), accent,
    keep-dim. Paint target `wallSpan` (state/paint.ts), pure picking in room3d/pick.ts (tests), scene rayAt /
    setSelected / setDraft / setOrbit. Not browser-tested here (no Chromium); no e2e spec yet.
  - A new target (setTarget, resetTarget) gives a hand-tuned zone back to the solver, keeping fixtures the designer
    moved, so a zone whose lights were all deleted gets lights again. Heat (plan and 3D) now shows a zone without
    fixtures of its own; no heat only while nothing in the room is lit. Store tests.
  - Zone interplay: `SolveOptions.neighbourLight` (on in the app, off for golden parity). An ambient, task or path zone
    that the other zones already light to its target, with no point under its minimum (or 70 % of the target), places
    none of its own and says so in its trace; it places again once they no longer do. Demo rooms: the lobby entry path
    drops from 22.7 to 13.0 fc (max 10) and the lobby balances inside its ranges; one data-hall aisle drops its
    fixture. Test: core/test/solver-neighbour.test.ts.
- [x] Follow-up (LJ, three more asks):
  - Wall-zone heat in 3D: the heat patch of a wall zone was lifted into the wall (the quad normal pointed outward), so
    the wall face hid it. `IntentHeat.normal` (the face the light falls on) and `heatLift` (room3d/describe.ts) lift it
    toward the room, for the quick estimate and the full calculation alike. The plan strip already had the data.
    Test: room3d/pick.test.ts ("3D heat on wall zones").
  - Labels and the zone card: plan labels step off luminaires (`placeLabels` obstacles: a nudge or a small sideways
    shift, and only sit on one when nothing near is free; the selected label too). The zone card sits beside its zone
    (right, left, below, above, or under or above the label) where it covers the least of the zone, the luminaires and
    the other zones, never its own label (`cardNearZone`, zone/position.ts). Tests: plan.test.ts, position.test.ts.
  - Luminaire choice by type: the table's luminaire menu and a new select on the zone card list generic types only
    (those that suit the zone, its default first and marked suggested), never one row per lumen package; the demo
    catalogue's packaged products count as their type, real and uploaded products keep their rows (library first).
    Picking a type calls `setProductType`: an agent-picked choice of that family, so the solver still steps its
    packages to land on the target; the zone's default type goes back to automatic; a hand-tuned zone goes back to the
    solver, keeping moved fixtures. Tests: rows.test.ts, cards.test.ts, store.test.ts. e2e v2-flow checks the select
    is there (not run here).
- Evidence: typecheck and lint clean; unit tests core 973, scene 123, server 68, web 289, e2e unit 1; check:forbidden
  ok; vite build ok.
