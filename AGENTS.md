# Agent Guidelines: ai-ts-test-harness

This document provides essential instructions for autonomous agents (like Cursor, GitHub Copilot, or CLI agents) working on the `ai-ts-test-harness` repository.

## Build/Lint/Test

- `pnpm run verify`: Runs typecheck, lint, knip, format check, build, and tests with coverage.
- `pnpm run test`: Runs unit tests.
- `pnpm run test:coverage`: Runs unit tests with coverage.
- `pnpm exec vitest <file>`: Runs a specific test file.
- `pnpm run typecheck`: Type-checks source, tests, and configuration.
- `pnpm run lint`: Lints the codebase with type-aware Oxlint.
- `pnpm run format`: Formats the codebase with Oxfmt.
- `pnpm run knip`: Checks for unused files, exports, and dependencies.
- `pnpm run run`: Builds and runs the CLI harness.

## Project Overview

A modern project built with ai-ts-test-harness, emphasizing type safety, performance, and best practices.

## Build, Lint, and Test Commands

### Core Commands

- **Install dependencies:** `pnpm install`
- **Build project:** `pnpm run build`
- **Type check:** `pnpm run typecheck`
- **Lint code:** `pnpm run lint` (type-aware `oxlint`)
- **Format code:** `pnpm run format` (`oxfmt`)
- **Check formatting:** `pnpm run format:check`
- **Check unused code and dependencies:** `pnpm run knip`
- **Run all tests:** `pnpm run test` (`vitest`)
- **Run test coverage:** `pnpm run test:coverage` (`vitest` with coverage)
- **Run verification suite:** `pnpm run verify` (typecheck + lint + knip + format check + build + test coverage)

### CLI Runtime Options

- `--model <model>`: LLM model identifier to query (bare model id or `provider/model`).
- `--thinking <on|off>`: Configure provider reasoning effort hints; default is `off`.
- `--debug`: Prints the full prompt and raw response for each LLM call.
- `--llm-timeout <seconds>`: Per-request LLM timeout in seconds; default is `120` (2 minutes).
- `--vitest-timeout <seconds>`: Per-test Vitest timeout in seconds; default is `60`.
- `--test <name>`: Executes only the specified problem by exact name.

### Connection/Auth Commands

- `login [provider]`: Create/update a saved connection (`ollama` + PI provider ids from `@earendil-works/pi-ai`, such as `openai`, `openai-codex`, `anthropic`, `github-copilot`, `openrouter`, ...).
- `logout <connection>`: Remove a saved connection.
- `auth list`: Show configured connections and the default one.
- `auth use <connection>`: Set default connection.
- `models [search]`: List available models for saved connections.

The CLI resolves endpoint and credentials from saved login connections in `~/.ai-ts-test-harness/auth.json`.

Authentication notes:
- `openai-codex` supports browser OAuth (`login openai-codex --oauth`) for ChatGPT Plus/Pro subscriptions.
- Other PI OAuth providers (for example `anthropic`, `github-copilot`, `google-gemini-cli`, `google-antigravity`) are also available via `login <provider> --oauth`.
- `openrouter` supports browser OAuth (`login openrouter --oauth`) and API keys.
- `openai` currently uses API keys.

The CLI prints the resolved runtime parameters at startup to make debugging runs reproducible.

### Targeted Testing

- **Run a single test file:** `pnpm exec vitest src/index.test.ts`
- **Run tests matching a pattern:** `pnpm exec vitest -t "feature"`
- **Watch mode:** `pnpm exec vitest`

## Code Style & Conventions

### Language & Runtime

- **TypeScript:** Strict mode is mandatory. Use explicit types for function boundaries.
- **Node.js:** Targets >= 26.0.0.
- **ESM:** The project uses ES Modules (`"type": "module"` in `package.json`).

### Imports

- **Extensions:** Use `.ts` extensions in relative imports (e.g., `import { main } from './lib.ts';`), matching the bundler TypeScript configuration.
- **Built-ins:** Use the `node:` prefix for built-in modules (e.g., `import path from 'node:path';`).

### Formatting

- **Tooling:** oxfmt is enforced via `pnpm run format:check` in `pnpm run verify`.
- **Indentation:** Tabs are used for indentation.
- **Quotes:** Single quotes for strings, except when double quotes prevent escaping.

### Architecture & Types

- **Modularity:** Keep logic modularized.
- **Type Safety:** Use `zod` for runtime schema validation and `z.infer` for type definitions.
- **Immutability:** Prefer `readonly` and `const` where possible to ensure data integrity.

### Naming Conventions

- **Variables/Functions:** `camelCase`.
- **Constants:** `UPPER_SNAKE_CASE`.
- **Files:** `camelCase.ts` for new modules; existing `kebab-case.ts` files remain unchanged.

### Error Handling

- **CLI Errors:** Throw descriptive errors.
- **Safety:** Always use `try...finally` or `using` (if applicable) to ensure resources like file handles or connections are closed.
- **Validation:** Validate all user inputs and CLI arguments using Zod schemas before processing.

## Problem Definition Workflow

- Problem definitions live in `src/problems/` as recursive category directories.
- Each problem is a directory containing `problem.json`, `files/`, and `tests/`.
- The loader/validator is implemented in `src/load-problems.ts`.
- Required metadata fields in `problem.json`: `version`, `description`.
- Optional metadata fields in `problem.json`: `llm_timeout` (seconds, overrides global LLM timeout for that problem).
- Category is derived from the problem directory's parent path (relative to `src/problems`).
- Problem name is derived from the problem directory name.

### Refactor Test Expectations

- For `direct-refactor` problems, tests should validate both:
  - **Behavioral correctness** (the refactored code still works as intended), and
  - **Targeted structural change** (required constructs changed/removed).
- Prefer focused regex/semantic assertions over exact full-output string comparisons to avoid brittle failures caused by formatting differences.

## Mandatory Completion Protocol (Definition of Done)

No task involving code changes is considered complete until the agent provides the following "Evidence of Done" in its final response:

1. **Verification:** The agent MUST run `pnpm run verify` and include the full terminal output showing that typecheck, lint, knip, format check, build, and test coverage all pass.
2. **Test Coverage:** The agent MUST ensure that all new code is covered by tests and all existing tests pass.

**Failure to provide these logs means the task is INCOMPLETE.** The user is encouraged to reject any response that lacks this section.

## Git Workflow

- **Conventional Commits:** Adhere to the specification (e.g., `feat:`, `fix:`, `chore:`, `test:`).
- **Hooks:** Husky runs `pnpm run verify` on pre-commit. Do not bypass hooks.
- **Branches:** Use descriptive branch names like `feat/feature-name` or `fix/issue-description`.
