---
description: Project rules for BrickVault — GitHub-only Cloud Run deployments via GitHub Actions
---

# Project Rules: BrickVault

## Deployment Policy (GitHub-Only)

- **Never deploy to Cloud Run manually.** Do not run `gcloud run deploy`, `gcloud alpha run deploy`, or `gcloud beta run deploy` from local or remote agent sessions.
- **Deploy exclusively through GitHub (`amthorn/brickvault-lego`).** Production deployments to Cloud Run (`brickvault-lego`, project `brickvault-lego-2026`, region `us-east1`) are managed solely by `.github/workflows/deploy-cloud-run.yml` via Workload Identity Federation.
- **Standard Workflow**:
  1. Create a feature branch and implement changes.
  2. Verify locally before pushing (`bun run build` and `node --check server.js`).
  3. Push the branch and open a pull request targeting `main` — GitHub Actions automatically runs `Type-check & Build`.
  4. Merge the pull request into `main` — GitHub Actions automatically builds, prunes dev dependencies, deploys to Cloud Run, and verifies `/api/health`.
- Manual re-deployments, if ever needed, should be triggered via GitHub Actions (`workflow_dispatch` on `.github/workflows/deploy-cloud-run.yml`), not from the CLI.
