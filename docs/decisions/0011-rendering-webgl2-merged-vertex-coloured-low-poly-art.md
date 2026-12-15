# ADR 0011: Rendering: WebGL2, merged vertex-coloured low-poly art

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Quest 3 draw-call and fill-rate budgets (review D11).

## Decision

three.js `WebGLRenderer` with XR enabled. Low-poly art is built procedurally from primitives
with baked vertex colours and merged per material; repeated dungeon pieces use `InstancedMesh`.
Lambert lighting, no shadows. Review D11 proposed a shared palette texture; vertex colours do the
same job with zero textures, so that is what was built.

## Notes

WebGPU stays a later evaluation. Headset frame rates are unmeasured.
