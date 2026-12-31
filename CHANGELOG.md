# Changelog

All notable changes to **Layered Companion Studio** are documented in this file.

## [v1.2.0] - 2027-01-01

### Added
- **Pure-Dialogue Long-Term Memory System v2 (`src/memory/*`)**:
  - Zero-Node.js pure TypeScript memory kernel shared identically by the Desktop Node server (`NodeFsMemoryAdapter`) and Android standalone backend (`IndexedDbMemoryAdapter`).
  - Event-sourced `EpisodeLeaf` + ordered `ManualMemoryOp` deterministic replay (`book.json`) with automatic reconciliation on turn delete, regenerate, or `omit` toggle.
  - Multi-level `L0 / L1 / L2` summary forest with intactness minimal-splitting (`selectViewNodes`) and automatic compression (`5 L0 -> L1`, `4 L1 -> L2`).
  - Local `<5ms` zero-API 3-way RRF flashback retriever (Chinese Bigram + ASCII BM25, anchor/topic matching, and real-world Chinese temporal intent parsing) with dual-tier verbatim flashback & summary output.
  - Three-tier `lifeDetails` injection gate (`pinned <= 5`, time-bounded `active` with `until` expiration, keyword-woken `archive`), 4-state `plans` tracker (`open` / `done` / `cancelled` / `failed`), dual-axis affinity (`affinityInner` × `affinityOuter`) + `dialogueFocus` card, and anti-omniscience `knowledge` boundary + minimal `public-card` & cross-character `world-events`.
  - One-time lossless migration from legacy v1 Markdown memory files (`memory.md`, `user-profile.md`, `world-events.md`) and id-less `history.jsonl`, with rolling backups (max 3 per file) and auto-synced read-only `memory.md` mirror.
- **Memory Ledger Workbench UI (`ChatHistoryModal.tsx`)**:
  - Four-tab ledger interface (**Dialogue Log**, **Summary Forest**, **Life & Knowledge**, **Plans & Bonds**) with health banner, incremental & backfill-all consolidation, per-turn `omit` toggle, inline node editing/merging, and full `zh` / `en` / `ja` i18n.
- **Dual-Platform Architecture & Specs**:
  - Decoupled legacy Capacitor mobile build chain via `@platform-mobile` alias, added `docs/DUAL_PLATFORM_GUIDELINES.md`, `docs/specs/`, and touch reaction helpers.
- **Comprehensive Unit Tests**:
  - Added `tests/memory-engine-v2.test.ts` covering replay, reconciliation, minimal splitting, 3-tier life details gate, `<5ms` RRF recall, lossless migration, and HTTP bridge integration.

### Changed
- Updated `chat-bridge.ts`, `persona-store.ts`, `memory-store.ts`, and `local-backend.ts` to run on `MemoryCoordinator` while preserving legacy compatibility facades.
- Updated `README.md` to reflect the v2 pure-dialogue long-term memory architecture.

## [v1.1.2] - 2026-12-27

### Fixed
- Auto-repair legacy manifests and use native HTTP for sample download on mobile.
