# Razom delivery workflow

Humans own intent, specs and release decisions. The agent does the implementation.

## Environments

| Branch    | Environment | Who merges into it      | Purpose                                   |
|-----------|-------------|-------------------------|-------------------------------------------|
| `feature/*` | PR preview | —                     | Quick look at one feature in isolation    |
| `dev`     | Dev         | GitHub auto-merge (agent PRs), Valerii (the rest) | Integration of all finished features |
| `release` | UAT         | Valerii (PR from `dev`) | Acceptance testing of the next release    |
| `main`    | Production  | Valerii (PR from `release`) | Live users                            |

The agent never merges and never targets `release` or `main`.
Dev address: https://razom-dev.vercel.app (Vercel login needed).

## Steps

1. **Decision note** — `/decisions/NNN-title.md`: problem, evidence, options, choice.
2. **Spec** — `/specs/NN-feature.md` from `specs/_template.md`. Open a PR with only the spec.
3. **Spec review** — the agent reviews the spec automatically (`spec-review.yml`).
   Fix the spec until the verdict is "ready for implementation", then merge the spec.
4. **Implementation** — open an issue: `@claude implement specs/NN-feature.md`.
   The agent branches from `dev`, writes code and tests, and opens a PR into `dev`.
5. **Checks + preview** — tests run on the PR; Vercel deploys a preview.
   The code-reviewer agent (`code-review.yml`, a different model, read-only) checks the PR
   against the spec's acceptance criteria, posts a report and passes or fails the PR.
   If it fails, ask for fixes with an `@claude ...` comment on the PR;
   the reviewer re-checks after every new push. If it fails twice, look at the spec first.
6. **Merge to dev** — GitHub merges the agent's PR by itself when all of this is true:
   `test` and `code-review` passed, no conflicts, and no protected files changed.
   Vercel then deploys `dev`. Test the feature there, together with the others.
   Valerii merges by hand when the PR touches protected files: specs, decisions, agent rules,
   workflows, dependencies, build or deployment settings, environment files, or the database
   structure. The exact list is `PROTECTED` in `auto-merge.yml`.
   PRs that were not opened by the agent are never merged automatically.
7. **Cut a release** — PR `dev → release`. The UAT environment updates.
8. **UAT** — test every acceptance criterion of every feature in the release on UAT.
   Bugs: open an issue with `@claude fix ...` → fix goes to `dev` → re-promote to `release`.
9. **Release to production** — PR `release → main` with release notes. Merge = deploy.
   Smoke-test the main flows on production.
10. **Measure & learn** — check the spec's success metrics after release.
    Add a line to `/evals/log.md` for each feature.

## Hotfix (production bug)
Branch `hotfix/*` from `main` → PR into `main` → after merge, merge `main` back into
`release` and `dev` so nothing is lost.

## Stop auto-merge
GitHub → Settings → General → untick "Allow auto-merge". Everything then waits for Valerii.

## Rollback
Vercel dashboard → Deployments → promote the previous production deployment.

## Eval log format (`/evals/log.md`)
| Feature | Spec review issues | Passed AC first try? | Agent mistakes | Spec mistakes | Template change |
|---------|-------------------|----------------------|----------------|---------------|-----------------|
