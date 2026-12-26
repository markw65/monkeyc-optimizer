import { LookupDefinition } from "./optimizer-types";

export const enum SymbolStatus {
  Good,
  MaybeUndefinedForSomeProducts,
  IsUndefinedForSomeProducts,
  IsUndefinedForAllProducts,
}

export function categorizeLookupResults(
  productMask: bigint | undefined,
  results: LookupDefinition[] | null
): {
  status: SymbolStatus;
  definitelyMissingMask?: bigint;
  maybeMissingMask?: bigint;
} {
  if (!results) {
    return { status: SymbolStatus.IsUndefinedForAllProducts };
  }
  if (productMask == null) {
    return { status: SymbolStatus.IsUndefinedForSomeProducts };
  }
  let definitelyMissingMask = productMask;
  let maybeMissingMask = 0n;
  for (const ld of results) {
    if (!ld.parent && !ld.results.length) {
      maybeMissingMask |= productMask;
    }
    const dm = ld.definitelyMissingMask;
    const mm = ld.maybeMissingMask;
    if (dm != null) {
      definitelyMissingMask &= dm;
    }
    if (mm != null) {
      maybeMissingMask |= mm;
    }
  }
  const status =
    maybeMissingMask === 0n
      ? SymbolStatus.Good
      : definitelyMissingMask === 0n
        ? SymbolStatus.MaybeUndefinedForSomeProducts
        : definitelyMissingMask !== productMask
          ? SymbolStatus.IsUndefinedForSomeProducts
          : SymbolStatus.IsUndefinedForAllProducts;
  return { status, definitelyMissingMask, maybeMissingMask };
}
