import { StateNode } from "../optimizer-types";
import { ArrayTypeData } from "./array-type";
import {
  ClassType,
  ExactOrUnion,
  forEachUnionComponent,
  SingleValue,
  TypeTag,
  ValueTypes,
} from "./types";

const typesToClean =
  TypeTag.Array |
  TypeTag.Dictionary |
  TypeTag.Enum |
  TypeTag.Typedef |
  TypeTag.Function |
  TypeTag.Object |
  TypeTag.Class;

export function cleanTypeForProducts(type: ExactOrUnion, productMask: bigint) {
  if (!type.value) return null;
  const common = type.type & typesToClean;
  if (!common) return null;

  let changes = false;
  let mask = 0;
  const result: Record<number, SingleValue> = {};
  forEachUnionComponent(type, common, (t) => {
    if (!t.value) return;
    const cleaned = cleanTypeValue(t as ValueTypes, productMask);
    if (cleaned !== t.value) {
      changes = true;
    }
    result[t.type] = cleaned!;
    mask |= t.type;
  });
  if (!changes) return null;
  if (!mask) return { type: common };
  if (mask & (mask - 1)) {
    return { type: common, value: { ...result, mask } };
  }
  return { type: common, value: result[mask] } as ExactOrUnion;
}

function cleanList<T extends StateNode>(values: T | T[], productMask: bigint) {
  const list = Array.isArray(values) ? values : [values];
  const filtered = list.filter(
    (f) => f.productMask == null || (f.productMask & productMask) !== 0n
  );
  if (filtered.length !== list.length) {
    return filtered.length === 1 ? filtered[0] : filtered;
  }
  return values;
}

function cleanTypeValue<T extends ValueTypes>(
  t: T,
  productMask: bigint
): SingleValue {
  switch (t.type) {
    case TypeTag.Array: {
      return cleanArrayValue(t.value, productMask);
    }
    case TypeTag.Dictionary: {
      if (!t.value.value) {
        let changes = false;
        const updated = Array.from(t.value).map(([k, v]) => {
          const r = cleanTypeForProducts(v, productMask);
          if (r) {
            changes = true;
            return [k, r] as const;
          }
          return [k, v] as const;
        });
        return changes ? new Map(updated) : t.value;
      }
      const value = cleanTypeForProducts(t.value.value, productMask);
      return value ? { key: t.value.key, value } : t.value;
    }

    case TypeTag.Function:
      return cleanList(t.value, productMask);

    case TypeTag.Class:
      return cleanList(t.value, productMask);

    case TypeTag.Object: {
      const klass = cleanTypeForProducts(
        t.value.klass,
        productMask
      ) as ClassType | null;
      if (klass) {
        return { klass };
      }
      return t.value;
    }
    case TypeTag.Enum: {
      const enums = cleanList(t.value.enum, productMask);
      const value =
        t.value.value && cleanTypeForProducts(t.value.value, productMask);
      if (enums !== t.value.enum || value != null) {
        return { enum: enums, value: value ?? t.value.value };
      }
      return t.value;
    }
    case TypeTag.Typedef:
      return cleanList(t.value, productMask);
  }
  return t.value as SingleValue;
}

function cleanArrayValue(
  value: ArrayTypeData,
  productMask: bigint
): ArrayTypeData {
  if (Array.isArray(value)) {
    let changes = false;
    const clean = value.map((v) => {
      const r = cleanTypeForProducts(v, productMask);
      if (r) {
        changes = true;
        return r;
      }
      return v;
    });
    return changes ? clean : value;
  }

  if (value instanceof Set) {
    let changes = false;
    const clean = Array.from(value).map((v) => {
      const r = cleanArrayValue(v, productMask);
      if (r !== v) {
        changes = true;
        return r;
      }
      return v;
    });
    return changes ? (new Set(clean) as ArrayTypeData) : value;
  }

  return cleanTypeForProducts(value, productMask) ?? value;
}
