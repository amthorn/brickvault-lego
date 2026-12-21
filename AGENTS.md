---
description: Project rules for BrickVault — PR-first squash-merge workflow and GitHub-only Cloud Run deployments
---

# Project Rules: BrickVault

## Deployment Policy (GitHub-Only)

- **Never deploy to Cloud Run manually.** Do not run `gcloud run deploy`, `gcloud alpha run deploy`, or `gcloud beta run deploy` from local or remote agent sessions.
- **Deploy exclusively through GitHub (`amthorn/brickvault-lego`).** Production deployments to Cloud Run (`brickvault-lego`, project `brickvault-lego-2026`, region `us-east1`) are managed solely by `.github/workflows/deploy-cloud-run.yml` via Workload Identity Federation.
- Manual re-deployments, if ever needed, should be triggered via GitHub Actions (`workflow_dispatch` on `.github/workflows/deploy-cloud-run.yml`), not from the CLI.

## Pull Request & Merge Policy (PR-First, Squash Merge)

- **Never push directly to `main`.** Every change to BrickVault must go through a pull request targeting `main` so the repository preserves a clean, auditable change history.
- **No manual review required before merging.** Once checks pass on the pull request, squash-merge it into `main` automatically without waiting for user approval (unless the user explicitly asks to review first).
- **Standard Workflow**:
  1. Create a descriptive feature branch off the latest `origin/main` and implement changes.
  2. Verify locally before pushing (`bun run build` and `node --check server.js`).
  3. Push the feature branch and open a pull request targeting `main` with a clear title and summary — GitHub Actions automatically runs `Type-check & Build`.
  4. Wait for the `Type-check & Build` PR check to pass, then **squash-merge** the PR into `main` and delete the feature branch (`gh pr merge <num> --squash --delete-branch`).
  5. Merging into `main` automatically triggers GitHub Actions to build, prune dev dependencies, deploy to Cloud Run, and verify `/api/health`.
