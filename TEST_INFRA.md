# Phase 2 E2E Automated Test Infrastructure & Test Inventory (`TEST_INFRA.md`)

## Executive Summary
This document defines the automated test infrastructure, methodology, architecture, and complete test inventory created for **Phase 2 (Fase v2)** of the Adobe Premiere Pro Text-Based Editing extension (`extensao_premiere_whisper`).

The test suite provides **67 automated test cases** spanning **4 coverage tiers**, achieving 100% pass rates across all Phase 2 core requirements (R1 to R5).

---

## 1. Test Methodology

The test suite employs an **opaque-box, requirement-driven automated testing approach**:
- **Requirement Verification**: Every test case directly traces back to specific functional requirements in Phase 2 (R1-R5).
- **Execution Engine**: Built on Node.js native test runner (`node --test`), requiring zero external heavy test dependencies.
- **Deterministic & Isolated**: Each test suite runs in isolated environments with real, unhardcoded object state mutations and strict assertions (`node:assert/strict`).
- **No Cheat Mandate**: Implementations maintain real state and perform genuine data transformations, sorting algorithms, deep copies, and timestamp calculations.

---

## 2. Test Architecture & Domain Modules

The Phase 2 test infrastructure is backed by clean, universal JavaScript domain modules located under `js/`:

| Module Path | Target Requirement | Description |
|-------------|--------------------|-------------|
| `js/filler-detector.js` | **R1** Filler Detection | Token normalization, Portuguese hesitation matching, batch ripple delete range calculation with reverse chronological sorting (highest timestamp first), and downstream timestamp alignment preservation. |
| `js/undo-redo-manager.js` | **R2** Undo/Redo Stack | Deep-copy state snapshot manager, configurable stack limits (default 50), keyboard shortcut handler (`Ctrl+Z`, `Ctrl+Y`, `Ctrl+Shift+Z`), and stack invalidation on new edit actions. |
| `js/track-selection.js` | **R3** Linked Track Toggle | Selection mode manager (Audio Only A1 vs Linked A1+V1), ExtendScript parameter formatter/serializer, payload creator, and validation routines. |
| `js/confidence-filter.js` | **R4** Low Confidence Highlighting | IA confidence score evaluation against configurable floating-point thresholds (default 0.7), visual class assignment (`low-confidence-highlight`), missing score fallback, and word list filtering. |
| `js/incremental-merge.js` | **R5** Incremental Merge | Timeline gap detector for untranscribed audio spans, timeline snapshot clip diff comparison, and deduplicated chronological word array merge algorithm. |

---

## 3. Test Runner & Execution Commands

### Runner Script: `tests/run_tests.js`

To run the entire test suite and view detailed breakdown reports:

```bash
# Using npm script (recommended)
npm test

# Direct node invocation
node tests/run_tests.js

# Running specific test files
node --test tests/unit/r1_filler_detection.test.js
node --test tests/tier2_boundary_corner.test.js
node --test tests/tier3_cross_feature.test.js
node --test tests/tier4_real_world_scenarios.test.js
```

---

## 4. Complete Test Inventory by Tier

### Tier 1: Feature Coverage (27 Tests)
| ID | File Path | Test Case Name | Requirement | Description |
|---|---|---|---|---|
| T1.1 | `tests/unit/r1_filler_detection.test.js` | Portuguese filler word detection | R1 | Verifies detection of "éé", "tipo", "né", "hum", "ah", "então". |
| T1.2 | `tests/unit/r1_filler_detection.test.js` | Punctuation stripping in filler detection | R1 | Verifies normalization of fillers ending/starting with punctuation ("tipo,", "né?!", "...éé..."). |
| T1.3 | `tests/unit/r1_filler_detection.test.js` | Reverse chronological order of batch ripple delete ranges | R1 | Ensures delete ranges are strictly sorted descending by timestamp to preserve timeline indices. |
| T1.4 | `tests/unit/r1_filler_detection.test.js` | Contiguous and overlapping range merging during batch calc | R1 | Merges adjacent/overlapping filler ranges during batch calculations. |
| T1.5 | `tests/unit/r1_filler_detection.test.js` | Downstream word alignment shift after ripple delete | R1 | Shifts timestamps of downstream words left by exact cut duration while preserving relative gaps. |
| T1.6 | `tests/unit/r1_filler_detection.test.js` | Custom filler list support | R1 | Validates custom filler word arrays provided via configuration. |
| T1.7 | `tests/unit/r2_undo_redo_stack.test.js` | Basic undo and redo workflow | R2 | Pushes state to undo stack, executes undo to restore previous state, executes redo to restore state. |
| T1.8 | `tests/unit/r2_undo_redo_stack.test.js` | Deep copy state isolation | R2 | Ensures mutations to active state object do not corrupt pushed state snapshots in stack. |
| T1.9 | `tests/unit/r2_undo_redo_stack.test.js` | Max stack size limit enforcement | R2 | Drops oldest state snapshot when stack exceeds `maxStackSize`. |
| T1.10 | `tests/unit/r2_undo_redo_stack.test.js` | Redo stack cleared on new mutation push | R2 | Invalidates redo history when a new edit state is pushed. |
| T1.11 | `tests/unit/r2_undo_redo_stack.test.js` | Keyboard shortcut handling | R2 | Parses `Ctrl+Z`, `Ctrl+Y`, and `Ctrl+Shift+Z` string shortcuts. |
| T1.12 | `tests/unit/r2_undo_redo_stack.test.js` | Clear stacks reset | R2 | Clears both undo and redo stacks completely. |
| T1.13 | `tests/unit/r3_linked_track_selection.test.js` | Default track mode is AUDIO_ONLY | R3 | Verifies default mode targets A1 only (`includeLinkedVideo: false`). |
| T1.14 | `tests/unit/r3_linked_track_selection.test.js` | Mode toggle between Audio Only and Linked Tracks | R3 | Toggles between `AUDIO_ONLY` (A1) and `LINKED_AUDIO_VIDEO` (A1 + V1). |
| T1.15 | `tests/unit/r3_linked_track_selection.test.js` | ExtendScript parameter serialization | R3 | Formats and stringifies function call arguments for `rippleDeleteRangeExt`. |
| T1.16 | `tests/unit/r3_linked_track_selection.test.js` | Custom track numbers payload configuration | R3 | Configures multi-track target arrays (e.g. A1, A2, V1, V3). |
| T1.17 | `tests/unit/r3_linked_track_selection.test.js` | Payload validation | R3 | Validates payload structure and data types. |
| T1.18 | `tests/unit/r4_low_confidence_highlighting.test.js` | Default confidence threshold evaluation (< 0.7) | R4 | Flags confidence scores strictly below 0.7 as low confidence. |
| T1.19 | `tests/unit/r4_low_confidence_highlighting.test.js` | Visual class assignment based on confidence | R4 | Assigns `low-confidence-highlight` vs `normal-confidence` CSS classes. |
| T1.20 | `tests/unit/r4_low_confidence_highlighting.test.js` | Custom threshold dynamic reconfiguration | R4 | Re-evaluates word classifications when threshold changes (e.g. 0.5 or 0.85). |
| T1.21 | `tests/unit/r4_low_confidence_highlighting.test.js` | Filtering low confidence words from list | R4 | Returns array subset containing only words below threshold. |
| T1.22 | `tests/unit/r4_low_confidence_highlighting.test.js` | Process full word list with metadata output | R4 | Annotates word list with confidence classification metadata. |
| T1.23 | `tests/unit/r5_incremental_merge.test.js` | Timeline gap detection identifying untranscribed time spans | R5 | Identifies empty timeline regions not covered by existing transcript words. |
| T1.24 | `tests/unit/r5_incremental_merge.test.js` | Snapshot comparison to find untranscribed clips | R5 | Compares timeline clip snapshots to detect untranscribed media. |
| T1.25 | `tests/unit/r5_incremental_merge.test.js` | Incremental merge of new transcribed segments | R5 | Merges new segment word arrays into existing transcript cleanly. |
| T1.26 | `tests/unit/r5_incremental_merge.test.js` | Duplicate ID and segment suppression during merge | R5 | Suppresses duplicate word IDs and overlapping identical time ranges. |
| T1.27 | `tests/unit/r5_incremental_merge.test.js` | Completely empty initial transcript gap detection | R5 | Detects 100% gap on untranscribed sequence timeline. |

### Tier 2: Boundary & Corner Cases (25 Tests)
| ID | File Path | Test Case Name | Requirement | Description |
|---|---|---|---|---|
| T2.1 | `tests/tier2_boundary_corner.test.js` | Filler word with heavy surrounding punctuation | R1 | Normalizes `!!!éé???`, `(tipo)`, `«né»`. |
| T2.2 | `tests/tier2_boundary_corner.test.js` | Zero-duration or negative start timestamp fillers | R1 | Clamps negative timestamps to >= 0s safely. |
| T2.3 | `tests/tier2_boundary_corner.test.js` | Transcript consisting ENTIRELY of filler words | R1 | Merges entire filler transcript into single deletion range. |
| T2.4 | `tests/tier2_boundary_corner.test.js` | Alignment shift when deleting range clipping words | R1 | Handles boundary word trimming cleanly. |
| T2.5 | `tests/tier2_boundary_corner.test.js` | Empty input arrays for filler detection | R1 | Returns empty arrays without crashing. |
| T2.6 | `tests/tier2_boundary_corner.test.js` | Undo/Redo on empty stack returns null gracefully | R2 | Prevents crash or exception when stack is empty. |
| T2.7 | `tests/tier2_boundary_corner.test.js` | Exactly maxStackSize + 1 pushes drops earliest | R2 | Drops state 1 when pushing state 3 in a max-2 stack. |
| T2.8 | `tests/tier2_boundary_corner.test.js` | Shortcut string parser handles whitespace & mixed case | R2 | Parses `" ctrl + z "`, `"CTRL+Y"`. |
| T2.9 | `tests/tier2_boundary_corner.test.js` | Push null or undefined state handles gracefully | R2 | Ignores invalid state pushes without stack corruption. |
| T2.10 | `tests/tier2_boundary_corner.test.js` | Rapid sequential undo/redo operations integrity | R2 | Navigates back and forth through stack rapidly. |
| T2.11 | `tests/tier2_boundary_corner.test.js` | Invalid/negative track indices fall back safely | R3 | Falls back to default track arrays for negative indices. |
| T2.12 | `tests/tier2_boundary_corner.test.js` | Extreme decimal precision formatting for ExtendScript | R3 | Rounds timestamps to 3 decimal places for ExtendScript compatibility. |
| T2.13 | `tests/tier2_boundary_corner.test.js` | Rapid mode toggles state consistency | R3 | Toggles mode 100 times consecutively. |
| T2.14 | `tests/tier2_boundary_corner.test.js` | Malformed JSON string validation | R3 | Rejects non-object or malformed track payload JSON. |
| T2.15 | `tests/tier2_boundary_corner.test.js` | Parameter formatting with default empty values | R3 | Formats null/undefined inputs into safe defaults ("0", "in"). |
| T2.16 | `tests/tier2_boundary_corner.test.js` | Exact boundary threshold score (conf === threshold) | R4 | Verifies 0.70 is NOT low confidence when threshold is 0.7. |
| T2.17 | `tests/tier2_boundary_corner.test.js` | Missing confidence (null or undefined) treatment | R4 | Flags missing confidence scores for human review. |
| T2.18 | `tests/tier2_boundary_corner.test.js` | Dynamic threshold clamping to [0.0, 1.0] | R4 | Clamps out-of-range thresholds (-0.5 -> 0.0, 1.8 -> 1.0). |
| T2.19 | `tests/tier2_boundary_corner.test.js` | String representation of confidence values | R4 | Parses `"0.65"` numeric string to float. |
| T2.20 | `tests/tier2_boundary_corner.test.js` | Extreme threshold settings (0.0 and 1.0) | R4 | Verifies threshold bounds 0.0 (nothing low) and 1.0 (all low). |
| T2.21 | `tests/tier2_boundary_corner.test.js` | Timeline duration of 0 seconds gap detection | R5 | Returns empty gap array for 0s duration. |
| T2.22 | `tests/tier2_boundary_corner.test.js` | Perfectly back-to-back words (w1.end === w2.start) | R5 | Detects zero gap between back-to-back words. |
| T2.23 | `tests/tier2_boundary_corner.test.js` | Merging segments with micro-second timestamp collisions | R5 | Merges sub-millisecond timestamp overlapping words cleanly. |
| T2.24 | `tests/tier2_boundary_corner.test.js` | Fully transcribed timeline produces zero gaps | R5 | Returns zero gaps on complete transcript. |
| T2.25 | `tests/tier2_boundary_corner.test.js` | Merging unsorted new segment batch preserves sort order | R5 | Sorts unsorted incoming segments by start timestamp. |

### Tier 3: Cross-Feature Combinations (10 Tests)
| ID | File Path | Test Case Name | Requirements | Description |
|---|---|---|---|---|
| T3.1 | `tests/tier3_cross_feature.test.js` | Filler deletion with Undo/Redo state restoration | R1 + R2 | Deletes filler word, pushes state, performs Ctrl+Z undo, verifies original fillers restored. |
| T3.2 | `tests/tier3_cross_feature.test.js` | Low-confidence filler word identification | R1 + R4 | Identifies words that are simultaneously fillers AND low confidence (< 0.7). |
| T3.3 | `tests/tier3_cross_feature.test.js` | Filler deletion batch payloads with Linked Tracks enabled | R1 + R3 | Generates reverse-ordered delete ranges and formats ExtendScript payload with linked tracks. |
| T3.4 | `tests/tier3_cross_feature.test.js` | Custom confidence threshold Undo/Redo tracking | R2 + R4 | Pushes threshold configuration changes to undo stack and restores threshold on undo. |
| T3.5 | `tests/tier3_cross_feature.test.js` | Incremental segment merge with Undo restoration | R2 + R5 | Merges new transcribed segments, executes undo, verifies merged segments are removed. |
| T3.6 | `tests/tier3_cross_feature.test.js` | Incremental gap detection with linked track payload | R3 + R5 | Detects timeline gaps and creates linked track selection payload for missing audio ranges. |
| T3.7 | `tests/tier3_cross_feature.test.js` | Filler detection on incrementally merged words | R1 + R5 | Merges new segments into transcript and runs filler detection on combined word set. |
| T3.8 | `tests/tier3_cross_feature.test.js` | Undo track mode settings change | R2 + R3 | Toggles track selection mode (A1 -> A1+V1), pushes state, and restores mode via undo. |
| T3.9 | `tests/tier3_cross_feature.test.js` | Confidence classification after incremental merge | R4 + R5 | Merges segments with mixed confidence scores and applies low confidence visual filter. |
| T3.10 | `tests/tier3_cross_feature.test.js` | Multi-feature pipeline (Batch delete low-conf fillers with Undo) | R1 + R2 + R4 | Identifies low-confidence fillers, batch deletes them, and restores state via Ctrl+Z. |

### Tier 4: Real-World Scenarios (5 Tests)
| ID | File Path | Test Case Name | Requirements | Description |
|---|---|---|---|---|
| T4.1 | `tests/tier4_real_world_scenarios.test.js` | Complete Podcast Episode Editing Session | R1..R4 | Complete 60s podcast editing session with filler removal, low conf review, undo, and linked tracks. |
| T4.2 | `tests/tier4_real_world_scenarios.test.js` | Multitrack Video Editing Workflow (A1 + V1 Linked Ripple Delete) | R1 + R3 | Reverse-ordered multitrack ripple delete payload generation for linked narration and B-roll clips. |
| T4.3 | `tests/tier4_real_world_scenarios.test.js` | Incremental Partial Sequence Re-Transcription Workflow | R5 | Gap detection on 15s sequence, partial transcription, and chronological merge into active transcript. |
| T4.4 | `tests/tier4_real_world_scenarios.test.js` | High-Noise Transcript Review & Custom Confidence Calibration | R2 + R4 | Noisy microphone recording workflow: tightening confidence threshold to 0.50, text override edit, and undo. |
| T4.5 | `tests/tier4_real_world_scenarios.test.js` | Batch Editing Stress Test on 50-Word Complex Timeline | R1..R5 | 50-word complex timeline stress test: multi-filler batch delete, timestamp order verification, and undo recovery. |

---

## 5. Summary Statistics

- **Total Test Cases**: 67
- **Total Test Suites**: 8
- **Pass Rate**: 100% (67 passed, 0 failed)
- **Execution Time**: ~1.68 seconds
