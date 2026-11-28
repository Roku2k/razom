# Agent eval log

One row per agent task. Purpose: measure the agents instead of trusting them,
and find out whether problems come from the agent or from the spec.

| Date | Task | Agent | Spec review issues | Passed first try? | Agent mistakes | Spec / process mistakes | Change made |
|------|------|-------|--------------------|-------------------|----------------|-------------------------|-------------|
| 2026-11-28 | Spec 03 check-in, review #4 | Spec reviewer | 6 + 4 nice-to-have (needs changes) | — | — | Real gaps: holder who left could still see the code, locked dead end, code collisions, caller vs module for 12 h check. Also: reviewer had no definition of "ready" | Spec v5 + test fixtures; spec reviewer now splits BLOCKING vs NON-BLOCKING findings |
| 2026-11-28 | Spec 03 check-in, review #3 | Spec reviewer | 4 + 1 risk (needs changes) | — | — | Function signatures and random draw order; leave rules conflicting with _core.md; handover end boundary; cancelled / <3 confirmed; combined ACs | Spec v4: signatures, draw order, leave rules aligned, 36 single-rule ACs, accepted-risks section |
| 2026-11-28 | Spec 03 check-in, review #2 | Spec reviewer | 7 (needs changes) | — | — | Implementation-level gaps: validation order, reason codes for "I'm here", random-source contract, code lifecycle, times relative to startsAt, holder leaving mid-window, field names vs _core.md | Spec v3: validation order, CODE_REQUIRED, random contract, code lifecycle, holder-leaves rule, _core.md fields aligned |
| 2026-11-28 | Spec 03 check-in, review #1 | Spec reviewer | 5 (needs changes) | — | — | Missing: result/error types, when the holder is chosen, status names vs _core.md, failed-attempt rules, empty decision rationale | Spec v2: module interface + reason codes, holder at 12 h check, 6 new ACs, _core.md aligned |
| 2026-11-26 | #4 README "About Razom" | Developer | — (no spec) | No — blocked | None: stopped as CLAUDE.md requires when no spec | Rules had no exception for docs-only work | Added docs/chore exception to CLAUDE.md (#7) |
| 2026-11-27 | #7 CLAUDE.md docs/chore exception | Developer | — (no spec, confirmed) | Yes | None | Agent pushes a branch but doesn't open the PR (tool behaviour) | Process: open PR via the "Create PR" link |
| 2026-11-28 | #8 Test setup (CI) | Pipeline | — | No — Tests check failed | — | Type check depended on local `.next` folder, missing in CI | Added `npm run typecheck` (next typegen + tsc) (#9); made `test` a required check |
