# ADR 0004: Fixed-point positions; grid occupancy derived

Status: Accepted (supersedes review D3). Implemented.
Date: 2026-12-15

## Context

Review D3 proposed integer 5 ft cells. The owner required free exploration, first person,
elevation, flying, sizes and movement between squares (amendment 2).

## Decision

- Positions are integer x/y/z in fixed-point units of 1/120 ft (a tenth of an inch). 600 units
  per 5 ft cell. +Y up; grid columns along +X, rows along +Z.
- Grid cells, footprints and occupancy are derived from position and creature size.
- Meters exist only in rendering: 1 ft = 0.3048 m.

## Notes

Movement in this milestone is still cell to cell; free movement arrives with first person.
