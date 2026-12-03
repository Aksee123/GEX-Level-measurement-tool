# Calculation methodology

GEX conventions vary between vendors and desks. This is a transparent, configurable baseline for the trial, not a universal standard. The client's or vendor's approved method takes precedence. Every rule below maps to a field in `src/config/methodology.ts`.

## Foundation: formula and units

`GEX = gamma x open_interest x multiplier x S^2 x 0.01` (`src/gex/formula.ts`)

- `gamma`: Black-Scholes gamma per share, per 1 index point.
- Result: US dollars of delta change for a 1% move in the underlying.
- If a vendor supplies gamma per contract or a precomputed GEX, this formula must not be applied as is.
- Sign: calls positive, puts negative. This is a modelling assumption. Open interest alone does not show whether dealers are long or short.

## S2: Exposure, aggregation, ranking, call wall

_(S2 writes this section.)_

## S3: Gamma flip and futures mapping

_(S3 writes this section.)_
