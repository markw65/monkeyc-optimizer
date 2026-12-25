import { log, logger, wouldLog } from "../logger";
import { mustBeIdentical } from "../type-flow/interp";
import { hasValue, TypeTag, ValueTypes } from "../type-flow/types";
import { Context, FuncEntry, functionToString } from "./bytecode";
import {
  InterpState,
  cloneState,
  getKnownValue,
  interpBytecode,
} from "./interp";
import { Bytecode, Opcodes, getOpInfo, opReadsLocal } from "./opcodes";

function markEscaped(allocIds: Set<Bytecode | false>, escaped: Set<Bytecode>) {
  for (const id of allocIds) {
    if (id !== false) escaped.add(id);
  }
}

function isKnownArraySet(
  aids: Set<Bytecode | false> | undefined | null
): aids is Set<Bytecode> {
  return aids != null && !aids.has(false);
}

function getNumber(
  state: InterpState,
  slot: number
): number | null | undefined {
  const v = getKnownValue(state, slot);
  return v?.type === TypeTag.Number ? v.value : null;
}

function identifyDeadAllocs(
  func: FuncEntry,
  context: Context,
  liveInState: Map<number, InterpState>
) {
  const allAllocs = new Set<Bytecode>();
  const allEscapes = new Set<Bytecode>();
  const containedIn = new Map<Bytecode, Set<Bytecode>>();
  const aputsToKill = new Set<Bytecode>();

  func.blocks.forEach((block) => {
    const bytecodes = block.bytecodes;
    if (!bytecodes.length) {
      return;
    }
    const localState = cloneState(liveInState.get(block.offset));
    const localEscapes = new Set<Bytecode>();
    const arrayValues = new Map<Bytecode, Array<ValueTypes | null>>();

    const processUnknown = (bc: Bytecode) => {
      const { pop } = getOpInfo(bc);
      for (let i = 0; i < pop; i++) {
        const e = localState.stack.at(~i);
        if (e?.allocIds) {
          markEscaped(e.allocIds, localEscapes);
          markEscaped(e.allocIds, allEscapes);
        }
      }
      const local = opReadsLocal(bc);
      if (local != null) {
        const e = localState.locals[local];
        if (e?.allocIds) {
          markEscaped(e.allocIds, localEscapes);
          markEscaped(e.allocIds, allEscapes);
        }
      }
    };
    const updateArrayValues = (
      bc: Bytecode,
      aIds: Set<Bytecode | false> | undefined,
      value: InterpState["stack"][number] | undefined
    ) => {
      const index = getNumber(localState, -localState.stack.length + 1);
      if (isKnownArraySet(aIds)) {
        if (index != null && index >= 0) {
          if (
            value &&
            hasValue(value.type) &&
            aIds.values().every((id) => {
              const v = arrayValues.get(id);
              if (v == null) return false;
              if (v.length <= index) return false;
              const cur = v[index];
              return cur != null && mustBeIdentical(cur, value.type);
            })
          ) {
            // This sets the array to its original value, so mark it for
            // deletion
            aputsToKill.add(bc);
            return;
          }
          if (aIds.size > 1) {
            // multiple arrays, so clear the values in the known slot.
            aIds.forEach((id) => {
              const v = arrayValues.get(id);
              if (v) {
                if (index < v.length) {
                  v[index] = null;
                } else {
                  // out of bounds write - just stop tracking it
                  arrayValues.delete(id);
                }
              }
            });
            return;
          }
          // We're writing to a known array, so just update the value in
          // it
          const id = [...aIds][0];
          const v = arrayValues.get(id);
          if (v && index < v.length) {
            v[index] = value && hasValue(value.type) ? value.type : null;
            return;
          }
        }
        // Unknown or out of bounds index - we can no longer track their
        // values
        aIds.forEach((id) => arrayValues.delete(id));
      } else {
        // we don't know which array is being written, so delete any already
        // escaped arrays
        localEscapes.forEach((id) => arrayValues.delete(id));
      }
    };

    let i = 0;
    while (i < bytecodes.length) {
      const bc = bytecodes[i++];
      switch (bc.op) {
        case Opcodes.newa:
        case Opcodes.newba: {
          allAllocs.add(bc);
          const size = getNumber(localState, -localState.stack.length);
          if (size != null && size >= 0 && size < 1000) {
            const avalue =
              bc.op === Opcodes.newa
                ? ({ type: TypeTag.Null } as const)
                : ({ type: TypeTag.Number, value: 0 } as const);
            const arr = Array(size).fill(avalue);
            arrayValues.set(bc, arr);
          }
          break;
        }
        case Opcodes.apush:
        case Opcodes.bapush:
        case Opcodes.newd:
        case Opcodes.hpush:
          allAllocs.add(bc);
          break;
        case Opcodes.dup:
        case Opcodes.lputv:
        case Opcodes.lgetv:
        case Opcodes.popv:
          break;
        case Opcodes.aputv:
        case Opcodes.aputvdup: {
          const array = localState.stack.at(-3);
          const value = localState.stack.at(-1);
          const aIds = array?.allocIds;
          updateArrayValues(bc, aIds, value);

          if (value?.allocIds) {
            if (!isKnownArraySet(aIds)) {
              markEscaped(value.allocIds, localEscapes);
              markEscaped(value.allocIds, allEscapes);
            } else {
              if (
                value.allocIds
                  .values()
                  .some((id) => id && arrayValues.has(id)) &&
                aIds.values().some((id) => !arrayValues.has(id))
              ) {
                // only local
                markEscaped(value.allocIds, localEscapes);
              }
              value.allocIds.forEach((vId) => {
                if (vId === false) return;
                const contained = containedIn.get(vId);
                if (!contained) {
                  containedIn.set(vId, new Set(aIds));
                } else {
                  aIds.forEach((id) => contained.add(id));
                }
              });
            }
          }
          break;
        }
        case Opcodes.invokem:
        case Opcodes.invokemz:
          processUnknown(bc);
          localEscapes.forEach((e) => arrayValues.delete(e));
          break;
        default:
          processUnknown(bc);
          break;
      }
      interpBytecode(bc, localState, context);
    }
  });
  let changes;
  do {
    changes = false;
    containedIn.forEach((parents, child) => {
      if (
        !allEscapes.has(child) &&
        parents.keys().some((p) => allEscapes.has(p))
      ) {
        allEscapes.add(child);
        changes = true;
      }
    });
  } while (changes);
  return {
    deadAllocs: new Set(allAllocs.keys().filter((bc) => !allEscapes.has(bc))),
    aputsToKill,
  };
}

export function removeDeadAllocs(
  func: FuncEntry,
  context: Context,
  liveInState: Map<number, InterpState>
) {
  const { deadAllocs, aputsToKill } = identifyDeadAllocs(
    func,
    context,
    liveInState
  );
  if (!deadAllocs.size && !aputsToKill.size) {
    return false;
  }

  let changes = false;

  func.blocks.forEach((block) => {
    const bytecodes = block.bytecodes;
    if (!bytecodes.length) {
      return;
    }
    const localState = cloneState(liveInState.get(block.offset));
    let i = 0;
    while (i < bytecodes.length) {
      const bc = bytecodes[i];
      switch (bc.op) {
        case Opcodes.aputv:
        case Opcodes.aputvdup: {
          if (!aputsToKill.has(bc)) {
            const arr = localState.stack.at(-3);
            if (
              !arr?.allocIds
                ?.values()
                .every((bc) => bc !== false && deadAllocs.has(bc))
            ) {
              break;
            }
          }
          const { push, pop } = getOpInfo(bc);
          const pops = Array(pop - push)
            .fill(0)
            .map((): Bytecode => ({
              op: Opcodes.popv,
              offset: context.nextOffset++,
            }));
          bytecodes.splice(i, 1, ...pops);
          changes = true;
          continue;
        }
      }
      interpBytecode(bc, localState, context);
      i++;
    }
  });

  logger(
    "dead-allocs",
    1,
    () => `${func.name}: Removed dead allocs in func ${func.name ?? "??"}}`
  );
  if (wouldLog("dead-allocs", 5)) {
    void log(functionToString(func, context));
  }

  return changes;
}
