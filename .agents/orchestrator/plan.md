# Project Plan: Adobe Premiere Pro Text-Based Editing Extension - Phase 2 (Fase v2)

## Architecture
Adobe Premiere Pro CEP (Common Extensibility Platform) Extension.
- **Frontend (Client)**: HTML5, CSS, JavaScript (UI panel, transcript viewer, undo/redo manager, selection controls).
- **Backend (Host / ExtendScript)**: Adobe ExtendScript (`.jsx`) for direct Premiere Pro sequence, track, clip, and timeline manipulation (Ripple Delete, selection, track targeting).
- **Python / Node backend/service**: Whisper transcription processing, timestamp generation, confidence scoring.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | M0: Codebase Exploration | Analyze architecture, existing Phase 1 code, ExtendScript API usages, and test framework | none | DONE |
| 2 | M1: Test Suite & Infrastructure | Create comprehensive E2E test suite (Tiers 1-4) for R1-R5 features, Publish TEST_READY.md | M0 | DONE |
| 3 | M2: R1 + R3 (Fillers & Linked Tracks) | Portuguese filler detection, batch Ripple Delete order, A1 only vs A1+V1 linked track toggle | M1 | DONE |
| 4 | M3: R2 + R4 (Undo/Redo & Low Confidence) | Undo/Redo stack manager (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z), low confidence UI highlighting | M1 | DONE |
| 5 | M4: R5 (Incremental Gap Transcription) | Timeline snapshot comparison, untranscribed clip detection, partial audio rendering & whisper merge | M2, M3 | DONE |
| 6 | M5: E2E Integration & Forensic Audit | Pass 100% E2E tests, Tier 5 adversarial coverage hardening, Forensic Integrity Audit | M4 | IN_PROGRESS |

## Interface Contracts
- **Host ExtendScript (JSX)** ↔ **Client Panel (JS)**:
  - `evalScript` bridge calls: ripple delete clip ranges, set active tracks, get timeline snapshot / clips.
  - JSON payload return for error handling and execution status.
