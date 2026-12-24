import { log, logger, wouldLog } from "../logger";
import { Context, FuncEntry, functionToString } from "./bytecode";
import { InterpState, cloneState, interpBytecode } from "./interp";
import { Bytecode, Opcodes, getOpInfo, opReadsLocal } from "./opcodes";

function markEscaped(allocIds: Set<Bytecode | false>, escaped: Set<Bytecode>) {
  for (const id of allocIds) {
    if (id !== false) escaped.add(id);
  }
}

function identifyDeadAllocs(
  func: FuncEntry,
  context: Context,
  liveInState: Map<number, InterpState>
) {
  const allAllocs = new Set<Bytecode>();
  const escaped = new Set<Bytecode>();
  const containedIn = new Map<Bytecode, Set<Bytecode>>();

  func.blocks.forEach((block) => {
    const bytecodes = block.bytecodes;
    if (!bytecodes.length) {
      return;
    }
    const localState = cloneState(liveInState.get(block.offset));
    let i = 0;
    while (i < bytecodes.length) {
      const bc = bytecodes[i++];
      switch (bc.op) {
        case Opcodes.newa:
        case Opcodes.apush:
        case Opcodes.newba:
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
          if (!value || !array) break;
          if (value.allocIds) {
            const aIds = array.allocIds;
            if (!aIds || aIds.has(false)) {
              markEscaped(value.allocIds, escaped);
            } else {
              value.allocIds.forEach((vId) => {
                if (vId === false) return;
                const contained = containedIn.get(vId);
                if (!contained) {
                  containedIn.set(vId, new Set(aIds as Set<Bytecode>));
                } else {
                  aIds.forEach((id) => contained.add(id as Bytecode));
                }
              });
            }
          }
          break;
        }
        default: {
          const { pop } = getOpInfo(bc);
          for (let i = 0; i < pop; i++) {
            const e = localState.stack.at(~i);
            if (e?.allocIds) {
              markEscaped(e.allocIds, escaped);
            }
          }
          const local = opReadsLocal(bc);
          if (local != null) {
            const e = localState.locals[local];
            if (e?.allocIds) {
              markEscaped(e.allocIds, escaped);
            }
          }
        }
      }
      interpBytecode(bc, localState, context);
    }
  });
  let changes;
  do {
    changes = false;
    containedIn.forEach((parents, child) => {
      if (!escaped.has(child) && parents.keys().some((p) => escaped.has(p))) {
        escaped.add(child);
        changes = true;
      }
    });
  } while (changes);
  return new Set(allAllocs.keys().filter((bc) => !escaped.has(bc)));
}

export function removeDeadAllocs(
  func: FuncEntry,
  context: Context,
  liveInState: Map<number, InterpState>
) {
  const deadAllocs = identifyDeadAllocs(func, context, liveInState);
  if (!deadAllocs.size) return false;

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
          const arr = localState.stack.at(-3);
          if (
            !arr?.allocIds
              ?.values()
              .every((bc) => bc !== false && deadAllocs.has(bc))
          ) {
            break;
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
    () => `${func.name}: Deferred pops in func ${func.name ?? "??"}}`
  );
  if (wouldLog("dead-allocs", 5)) {
    void log(functionToString(func, context));
  }

  return changes;
}
