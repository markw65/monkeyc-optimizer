import {
  ClassIdType,
  ClassMaskType,
  ClassStateNode,
  ProgramStateAnalysis,
} from "./optimizer-types";

export function isSubclassOf(
  maybeSubclass: ClassStateNode,
  klass: ClassStateNode
) {
  return (klass.descendantClassMask & maybeSubclass.thisClassId) !== 0n;
}

export function isSuperclassOf(
  maybeSuperclass: ClassStateNode,
  klass: ClassStateNode
) {
  return (klass.ancestorClassMask & maybeSuperclass.thisClassId) !== 0n;
}

/**
 * @deprecated Use {@link generateClassListFromMask} instead (wrap with `Array.from(...)` if an array is needed).
 */
export function getClassListFromMask(
  state: ProgramStateAnalysis,
  mask: ClassMaskType
): ClassStateNode[] {
  return Array.from(generateClassListFromMask(state, mask));
}

export function* generateClassListFromMask(
  state: ProgramStateAnalysis,
  mask: ClassMaskType
): Generator<ClassStateNode, void, unknown> {
  while (mask !== 0n) {
    const lowestBit = mask & -mask;
    mask ^= lowestBit;

    const cls = state.classByBit.get(lowestBit);
    if (cls) {
      yield cls;
    }
  }
}

export function initClassMasks(
  klass: ClassStateNode,
  index: number,
  _size: number
) {
  klass.thisClassId = 1n << BigInt(index);
  klass.ancestorClassMask = 0n;
  klass.descendantClassMask = 0n;
}

export function setClassDescendent(klass: ClassStateNode, id: ClassIdType) {
  klass.descendantClassMask |= id;
}

export function setClassAncestor(klass: ClassStateNode, id: ClassIdType) {
  klass.ancestorClassMask |= id;
}

export function removeDerivedClasses(
  classes: ClassStateNode | ClassStateNode[]
): ClassStateNode | ClassStateNode[] {
  if (!Array.isArray(classes)) return classes;
  const len = classes.length;
  if (len <= 1) return classes;

  if (len === 2) {
    const [a, b] = classes;
    if (a === b) return [a];
    if (isSubclassOf(b, a)) return [a];
    if (isSubclassOf(a, b)) return [b];
    return classes;
  }

  let excluded = 0n;
  for (let i = 0; i < len; i++) {
    excluded |= classes[i].descendantClassMask;
  }

  const result: ClassStateNode[] = [];
  for (let i = 0; i < len; i++) {
    const cls = classes[i];
    const bit = cls.thisClassId;

    if ((excluded & bit) === 0n) {
      excluded |= bit;
      result.push(cls);
    }
  }

  // If there's a cycle (a bug in the MonkeyC code) every element could be
  // pruned. In that case, just return the original list
  return result.length > 0 ? result : classes;
}
