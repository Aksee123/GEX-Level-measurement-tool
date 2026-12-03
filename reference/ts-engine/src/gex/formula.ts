/**
 * Core GEX formula (foundation, owned by the reviewer). Pure.
 *
 * GEX = gamma x open_interest x multiplier x S^2 x 0.01
 *
 * Units: gamma is per share per 1 index point. The result is dollars of
 * delta change for a 1% move in the underlying. If a vendor ever supplies
 * gamma per contract, or precomputed GEX, do NOT use this function as is.
 */
import type { OptionType } from "../types";
import type { SignConvention } from "../config/methodology";

/** Unsigned dollar gamma per 1% move. Returns 0 for zero OI, NaN for bad input. */
export function gexPerOnePct(gamma: number, openInterest: number, multiplier: number, spot: number): number {
  if (![gamma, openInterest, multiplier, spot].every(Number.isFinite)) return Number.NaN;
  return gamma * openInterest * multiplier * spot * spot * 0.01;
}

/** Apply the configured sign convention to an unsigned magnitude. */
export function applySign(magnitude: number, optionType: OptionType, sign: SignConvention): number {
  return (optionType === "call" ? sign.call : sign.put) * magnitude;
}
