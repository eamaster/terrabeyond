# ADR 0004: Explainable Next Best Observation & Deterministic Mission Evidence Graph

- **Status:** Accepted
- **Date:** 2026-12-04

## Context

Most planetary targets lack validated global Bayesian forward-model posteriors across heterogeneous orbital archives. Presenting heuristic scores as formal information-gain probabilities would violate scientific honesty.

## Decision

1. Implement `evaluateQuestionEvidence` and `recommendNextBestObservations` in `packages/evidence` using deterministic requirement matching, physical/instrumental feasibility gating _before_ ranking, transparent 4-criterion weighted priority scoring (`compositePriorityIndex`, classified `modelled`), and 4-profile sensitivity analysis.
2. Implement the Mission Evidence Graph (`packages/mission/src/evidenceGraph.ts`) as an explicit in-memory DAG with BFS dependency traversal and quantitative engineering sensitivity propagation, avoiding unnecessary graph database infrastructure.

## Consequences

- Every recommendation explains _what_, _where_, _when_, _why_, _missing evidence_, _assumptions_, and _limitations_, and explicitly disclaims operational spacecraft commanding.
