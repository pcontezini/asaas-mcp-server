# Repository Guidelines

## Project Structure & Module Organization
- Current tree is intentionally minimal; keep planning artifacts under `plans/`.
- Place application code in `src/` with clear domain-based subfolders; keep shared utilities in `src/common` or `src/lib`.
- Mirror modules with tests in `tests/`, matching names and relative paths for quick discovery.
- Store documentation in `docs/`, scripts and one-off tooling in `scripts/`, and example config in `config/` or `*.example.env`.

## Build, Test, and Development Commands
- Provide a Makefile or Taskfile with at least: `make setup` (install deps), `make fmt` (auto-format), `make lint` (static checks), `make test` (run all tests), and `make dev` (start local app/service).
- If using Node.js, expose npm scripts that map to the same verbs (`npm run lint`, `npm test`, etc.) so CI can call them consistently.
- Keep commands non-interactive and idempotent; prefer environment variables over prompts.

## Coding Style & Naming Conventions
- Adopt language-native formatters (e.g., `gofmt`, `rustfmt`, `black`, `prettier`) and run them via `make fmt`; never hand-edit formatted output.
- Indent with two spaces for YAML/JSON/Markdown; follow formatter defaults for code. Use snake_case for file names in Python, kebab-case for CLI scripts, and PascalCase for exported types/classes in JS/TS.
- Keep modules small and composable; prefer pure functions where possible and limit cross-module imports to avoid cycles.

## Testing Guidelines
- Co-locate unit tests under `tests/` and use descriptive names like `foo_service_test.go`, `test_payment_service.py`, or `payment.service.spec.ts` depending on the stack.
- Aim for at least 80% coverage on new code; prioritize edge cases and failure paths. Mock external services rather than hitting live endpoints.
- Provide fixtures and factories for test data; avoid brittle time- or network-dependent assertions.

## Commit & Pull Request Guidelines
- Use Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`). Keep scope names aligned with module directories (`feat: billing/ledger reconciliation`).
- Each PR should include a brief summary, testing notes (`make test` output or screenshots for UI changes), and any related issue links. Prefer small, reviewable PRs with single-purpose changes.
- Update or add documentation when behavior or endpoints change; include migrations or config updates in the PR description.

## Security & Configuration Tips
- Never commit secrets; use environment variables and provide sanitized `.example.env` files. Rotate keys immediately if leakage is suspected.
- Validate input at boundaries and log with care (no sensitive payloads). Keep dependencies patched and pin versions in lockfiles.
