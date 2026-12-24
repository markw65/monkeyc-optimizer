import { ExactOrUnion, hasValue, TypeTag } from "../type-flow/types";
import { log, logger, wouldLog } from "../util";
import {
  Block,
  blockToString,
  bytecodeToString,
  Context,
  FuncEntry,
  offsetToString,
} from "./bytecode";
import { cloneState, interpBytecode, InterpState } from "./interp";
import {
  Bytecode,
  getOpInfo,
  isCondBranch,
  opcodeMayThrow,
  Opcodes,
  opcodeSize,
  opReadsLocal,
} from "./opcodes";

interface ArrayWriteTarget {
  allocIds: Set<Bytecode | false> | undefined;
  index: number | null;
}

interface DeferredItem {
  /** The deferred store bytecode (`aputv`, `putv`, `lputv`, `popv`) */
  bc: Bytecode;
  /** Physical operand stack height at the moment this store was deferred */
  topDepth: number;
  /** Number of stack operands popped when this store executes */
  popCount: number;
  keptConsts: string[];

  /** Target identifier (`sym:<id>` or `local:<slot>`) for overwrite hazard checks */
  writeTarget: ArrayWriteTarget | string | null;
}

interface SafeCheckpoint {
  /** Next bytecode index in `block.bytecodes` to resume from on rollback */
  nextIndex: number;
  /** Length of `emitted` at this checkpoint */
  emittedLen: number;
  /** Snapshot of `deferredByDepth` at this checkpoint */
  deferredSnapshot: Map<number, DeferredItem>;
  /** Physical stack height at this checkpoint */
  depth: number;
  /** Number of duplicate constant pushes actually seen while deferred up to this checkpoint */
  hitsRealized: number;
  state: InterpState;
}

function arrayWritesConflict(
  a: ArrayWriteTarget,
  b: ArrayWriteTarget
): boolean {
  if (a.index !== null && b.index !== null && a.index !== b.index) {
    return false;
  }
  if (
    a.allocIds &&
    b.allocIds &&
    !a.allocIds.has(false) &&
    !b.allocIds.has(false) &&
    !a.allocIds.values().some((id) => b.allocIds?.has(id))
  ) {
    return false;
  }
  return true;
}

/**
 * Defers pure store bytecodes (`aputv`, `putv`, `lputv`, `popv`) within basic blocks
 * when their stored value is a >2-byte constant that is pushed again later in the
 * same block. Keeping the constant on the operand stack allows `interpFunc` on the
 * next pass to replace subsequent pushes with 2-byte `dup <depth>` instructions.
 */
export function deferPops(
  func: FuncEntry,
  context: Context,
  liveInState: Map<number, InterpState>
): boolean {
  let changed = false;

  func.blocks.forEach((block) => {
    const entryState = liveInState.get(block.offset) ?? cloneState(null);
    if (deferPopsInBlock(func, block, entryState, context)) {
      changed = true;
    }
  });

  return changed;
}

function getPushConstantKey(bc: Bytecode): string | null {
  if (opcodeSize(bc.op) <= 2) return null;
  switch (bc.op) {
    case Opcodes.ipush2:
    case Opcodes.ipush3:
    case Opcodes.ipush:
      return `N:${bc.arg}`;
    case Opcodes.lpush:
      return `L:${bc.arg}`;
    case Opcodes.fpush:
      return `F:${bc.arg}`;
    case Opcodes.dpush:
      return `D:${bc.arg}`;
    case Opcodes.spush:
      return `S:${bc.arg}`;
    case Opcodes.news:
      return `Str:${bc.arg}`;
    default:
      return null;
  }
}

function stackElemKey(type: ExactOrUnion): string | null {
  if (!hasValue(type)) return null;
  switch (type.type) {
    case TypeTag.Number:
      return `N:${type.value}`;
    case TypeTag.Long:
      return `L:${type.value}`;
    case TypeTag.Float:
      return `F:${type.value}`;
    case TypeTag.Double:
      return `D:${type.value}`;
    case TypeTag.Symbol:
      return `Sym:${type.value}`;
    case TypeTag.String:
      return `Str:${type.value}`;
    default:
      return null;
  }
}

function isPureStackValueOp(bc: Bytecode): boolean {
  switch (bc.op) {
    case Opcodes.nop:
    case Opcodes.dup:
    case Opcodes.getself:
    case Opcodes.lgetv:
    case Opcodes.getlocalv:
    case Opcodes.ipushz:
    case Opcodes.ipush:
    case Opcodes.ipush1:
    case Opcodes.ipush2:
    case Opcodes.ipush3:
    case Opcodes.lpush:
    case Opcodes.lpushz:
    case Opcodes.fpush:
    case Opcodes.fpushz:
    case Opcodes.dpush:
    case Opcodes.dpushz:
    case Opcodes.cpush:
    case Opcodes.bpush:
    case Opcodes.btpush:
    case Opcodes.bfpush:
    case Opcodes.npush:
    case Opcodes.spush:
    case Opcodes.news:
    case Opcodes.newa:
    case Opcodes.newba:
    case Opcodes.newd:
    case Opcodes.addv:
    case Opcodes.subv:
    case Opcodes.mulv:
    case Opcodes.divv:
    case Opcodes.modv:
    case Opcodes.andv:
    case Opcodes.orv:
    case Opcodes.xorv:
    case Opcodes.shlv:
    case Opcodes.shrv:
    case Opcodes.invv:
    case Opcodes.eq:
    case Opcodes.ne:
    case Opcodes.lt:
    case Opcodes.lte:
    case Opcodes.gt:
    case Opcodes.gte:
    case Opcodes.isnull:
      return true;
    default:
      return false;
  }
}

interface DeferrableStoreInfo {
  popCount: number;
  writeTarget: ArrayWriteTarget | string | null;
}

function classifyDeferrableStore(
  bc: Bytecode,
  state: InterpState
): DeferrableStoreInfo | null {
  const depth = state.stack.length;
  switch (bc.op) {
    case Opcodes.aputv: {
      // Stack: [..., array, index, value] -> pops 3
      const allocIds = state.stack[depth - 3]?.allocIds;
      const indexType = state.stack[depth - 2]?.type;
      const index =
        indexType && hasValue(indexType) && indexType.type === TypeTag.Number
          ? indexType.value
          : null;
      return depth >= 3
        ? { popCount: 3, writeTarget: { allocIds, index } }
        : null;
    }
    case Opcodes.putv: {
      // Stack: [..., value, symbol] -> pops 2
      if (depth < 2) return null;
      const symType = state.stack[depth - 1].type;
      const writeTarget =
        symType.type === TypeTag.Symbol && symType.value != null
          ? `sym:${symType.value}`
          : "sym:unknown";
      return { popCount: 2, writeTarget };
    }
    case Opcodes.lputv:
      // Stack: [..., value] -> pops 1
      return depth >= 1 && bc.arg !== 0
        ? { popCount: 1, writeTarget: `local:${bc.arg}` }
        : null;
    case Opcodes.popv:
      // Stack: [..., value] -> pops 1
      return depth >= 1 ? { popCount: 1, writeTarget: null } : null;
    default:
      return null;
  }
}

function mustKeepDeferred(
  item: DeferredItem,
  curIdx: number,
  state: InterpState,
  lastUseByConst: Map<string, number>
): boolean {
  const baseSlot = item.topDepth - item.popCount;
  return item.keptConsts.some((key) => {
    const lastUse = lastUseByConst.get(key) ?? -1;
    if (curIdx >= lastUse) return false;

    for (let s = baseSlot; s < item.topDepth; s++) {
      if (stackElemKey(state.stack[s].type) === key) {
        return !state.stack[s].equivs
          ?.keys()
          .some((e) => e < 0 && ~e < baseSlot);
      }
    }
    return false;
  });
}

function adjustDupArg(
  bc: Bytecode,
  depth: number,
  deferredByDepth: Map<number, DeferredItem>
): Bytecode {
  if (bc.op !== Opcodes.dup || deferredByDepth.size === 0) {
    return bc;
  }

  // Walk down physical slots from `depth - 1`, skipping slots owned by active deferrals,
  // until we have counted `bc.arg` live (un-deferred) slots.
  let liveSlotsSeen = 0;
  let physSlot = depth - 1;

  while (physSlot >= 0) {
    const deferredItem = deferredByDepth.get(physSlot + 1);
    if (deferredItem) {
      // Skip all `popCount` slots belonging to this deferred store
      physSlot -= deferredItem.popCount;
      continue;
    }
    if (liveSlotsSeen === bc.arg) {
      const newArg = depth - 1 - physSlot;
      return newArg === bc.arg ? bc : { ...bc, arg: newArg };
    }
    liveSlotsSeen++;
    physSlot--;
  }

  return bc;
}

function deferPopsInBlock(
  func: FuncEntry,
  block: Block,
  entryState: InterpState,
  context: Context
): boolean {
  const bytecodes = block.bytecodes;
  if (bytecodes.length < 4) return false;

  const counts = new Map<string, number>();
  const lastUseByConst = new Map<string, number>();

  for (let i = 0; i < bytecodes.length; i++) {
    const key = getPushConstantKey(bytecodes[i]);
    if (!key) continue;
    const nextCount = (counts.get(key) ?? 0) + 1;
    counts.set(key, nextCount);
    if (nextCount >= 2) {
      lastUseByConst.set(key, i);
    }
  }

  if (lastUseByConst.size === 0) return false;
  const logThisRun = wouldLog("defer-pops", 1);

  let state = cloneState(entryState);
  const emitted: Bytecode[] = [];
  let deferredByDepth = new Map<number, DeferredItem>();
  let hitsRealized = 0;
  let totalHitsRealized = 0;

  // Used to completely undo a deferral chain if no reuse ever happened (`hitsRealized === 0`)
  let firstDefer: {
    index: number;
    emittedLen: number;
    state: InterpState;
  } | null = null;

  // Used to roll back to the latest safe flush point where `hitsRealized > 0`
  let lastGoodCheckpoint: SafeCheckpoint | null = null;

  const isSafeFlushPoint = (
    curDepth: number,
    deferred: Map<number, DeferredItem>
  ): boolean => {
    if (deferred.size === 0) return true;
    let d = curDepth;
    let count = 0;
    while (count < deferred.size) {
      const item = deferred.get(d);
      if (!item) return false;
      d -= item.popCount;
      count++;
    }
    return d >= 0;
  };

  const maybeUpdateGoodCheckpoint = (nextIdx: number) => {
    if (deferredByDepth.size === 0) {
      firstDefer = null;
      lastGoodCheckpoint = null;
      return;
    }
    if (hitsRealized > 0) {
      if (isSafeFlushPoint(state.stack.length, deferredByDepth)) {
        lastGoodCheckpoint = {
          nextIndex: nextIdx,
          emittedLen: emitted.length,
          deferredSnapshot: new Map(deferredByDepth),
          depth: state.stack.length,
          hitsRealized,
          state: cloneState(state),
        };
      }
    }
  };

  const replayReadyAtTop = (curIdx: number) => {
    while (deferredByDepth.size > 0) {
      const d = state.stack.length;
      const item = deferredByDepth.get(d);
      if (!item) break;
      if (mustKeepDeferred(item, curIdx, state, lastUseByConst)) {
        break;
      }
      emitted.push(item.bc);
      deferredByDepth.delete(d);
      interpBytecode(item.bc, state, context);
    }
    if (deferredByDepth.size === 0) {
      totalHitsRealized += hitsRealized;
      hitsRealized = 0;
      firstDefer = null;
      lastGoodCheckpoint = null;
    }
  };

  const flushAllAtCurrentTop = () => {
    while (deferredByDepth.size > 0) {
      const d = state.stack.length;
      const item = deferredByDepth.get(d)!;
      if (logThisRun) {
        logger(
          "defer-pops",
          5,
          `emitting ${bytecodeToString(item.bc, context.symbolTable)}`
        );
      }
      emitted.push(item.bc);
      deferredByDepth.delete(d);
      interpBytecode(item.bc, state, context);
    }
    totalHitsRealized += hitsRealized;
    hitsRealized = 0;
    firstDefer = null;
    lastGoodCheckpoint = null;
  };

  const rollbackOrFlush = (curIdx: number): number => {
    if (deferredByDepth.size === 0) {
      return curIdx;
    }

    // Case 1: Current stack top is a clean unwind point and we realized at least one reuse
    if (hitsRealized > 0) {
      if (isSafeFlushPoint(state.stack.length, deferredByDepth)) {
        if (logThisRun) {
          logger("defer-pops", 5, `Flushing at index ${curIdx}`);
        }
        flushAllAtCurrentTop();
        return curIdx;
      }
    }

    // Case 2: Roll back to an earlier safe flush point that realized at least one reuse
    if (lastGoodCheckpoint !== null) {
      const cp = lastGoodCheckpoint;
      emitted.length = cp.emittedLen;
      deferredByDepth = new Map(cp.deferredSnapshot);
      state = cloneState(cp.state);
      hitsRealized = cp.hitsRealized;
      if (logThisRun) {
        logger("defer-pops", 5, `Rewind and flush at index ${cp.nextIndex}`);
      }
      flushAllAtCurrentTop();
      return cp.nextIndex;
    }

    // Case 3: Zero reuse was realized before hitting a barrier/end; undo from `firstDefer`
    const fd = firstDefer!;
    if (logThisRun) {
      logger("defer-pops", 5, `Dropping everything and reset to ${fd.index}`);
    }
    emitted.length = fd.emittedLen;
    deferredByDepth.clear();
    state = cloneState(fd.state);
    hitsRealized = 0;
    firstDefer = null;
    lastGoodCheckpoint = null;
    return fd.index;
  };

  let i = 0;
  while (i < bytecodes.length) {
    const bc = bytecodes[i];
    const depth = state.stack.length;
    let maxDeferredDepth = -1;
    for (const d of deferredByDepth.keys()) {
      if (d > maxDeferredDepth) maxDeferredDepth = d;
    }

    const storeInfo = classifyDeferrableStore(bc, state);
    let isNonDeferredSafeStore = false;
    if (storeInfo !== null) {
      const { popCount, writeTarget } = storeInfo;
      const baseSlot = depth - popCount;

      const hasOverwriteConflict =
        writeTarget !== null &&
        deferredByDepth
          .values()
          .some(
            typeof writeTarget === "string"
              ? (item) => item.writeTarget === writeTarget
              : (item) =>
                  item.writeTarget &&
                  typeof item.writeTarget !== "string" &&
                  arrayWritesConflict(item.writeTarget, writeTarget)
          );

      isNonDeferredSafeStore = !hasOverwriteConflict;

      const keptConsts: string[] = [];
      for (let s = baseSlot; s < depth; s++) {
        const k = stackElemKey(state.stack[s].type);
        if (!k) continue;
        const lastUse = lastUseByConst.get(k) ?? -1;
        if (lastUse <= i) continue;

        const coveredBelow =
          state.stack[s].equivs
            ?.keys()
            .some((e) => (e < 0 ? ~e < baseSlot : false)) ?? false;
        if (!coveredBelow) {
          if (!keptConsts.includes(k)) {
            keptConsts.push(k);
          }
        }
      }

      let overlapsExistingDeferral = deferredByDepth.has(depth);
      if (!overlapsExistingDeferral) {
        for (const item of deferredByDepth.values()) {
          const itemBase = item.topDepth - item.popCount;
          // Overlap occurs if intervals (baseSlot, depth) and (itemBase, item.topDepth) intersect
          if (baseSlot < item.topDepth) {
            if (depth > itemBase) {
              overlapsExistingDeferral = true;
              break;
            }
          }
        }
      }

      const shouldDefer =
        depth <= 240 &&
        !hasOverwriteConflict &&
        !overlapsExistingDeferral &&
        keptConsts.length > 0;

      if (shouldDefer) {
        if (deferredByDepth.size === 0) {
          firstDefer = {
            index: i,
            emittedLen: emitted.length,
            state: cloneState(state),
          };
          lastGoodCheckpoint = null;
        }

        deferredByDepth.set(depth, {
          bc,
          topDepth: depth,
          popCount,
          keptConsts,
          writeTarget,
        });

        maybeUpdateGoodCheckpoint(i + 1);
        i++;
        continue;
      }
    }

    const readLocal = opReadsLocal(bc);
    const readsDeferredLocal =
      readLocal != null
        ? Array.from(deferredByDepth.values()).some(
            (item) => item.writeTarget === `local:${readLocal}`
          )
        : false;

    const { pop } = getOpInfo(bc);

    const popsDeferredSlot =
      deferredByDepth.size > 0 && state.stack.length - pop < maxDeferredDepth;

    const isBarrier =
      isCondBranch(bc.op) ||
      (!isNonDeferredSafeStore &&
        (!isPureStackValueOp(bc) || opcodeMayThrow(bc.op))) ||
      readsDeferredLocal ||
      popsDeferredSlot;

    if (isBarrier) {
      if (deferredByDepth.size > 0) {
        const resumeIdx = rollbackOrFlush(i);
        if (resumeIdx < i) {
          const resumeBc = bytecodes[resumeIdx];
          emitted.push(resumeBc);
          interpBytecode(resumeBc, state, context);
          i = resumeIdx + 1;
          continue;
        }
      }
    }

    const pushKey = getPushConstantKey(bc);
    if (pushKey !== null) {
      for (const item of deferredByDepth.values()) {
        if (item.keptConsts.includes(pushKey)) {
          hitsRealized++;
          break;
        }
      }
    }

    const adjustedBc = adjustDupArg(bc, depth, deferredByDepth);
    emitted.push(adjustedBc);
    interpBytecode(adjustedBc, state, context);

    replayReadyAtTop(i);
    maybeUpdateGoodCheckpoint(i + 1);

    i++;
  }

  // End of basic block: flush or roll back any remaining deferrals
  if (deferredByDepth.size > 0) {
    const resumeIdx = rollbackOrFlush(bytecodes.length);
    for (let j = resumeIdx; j < bytecodes.length; j++) {
      emitted.push(bytecodes[j]);
    }
  }

  if (totalHitsRealized === 0 || emitted.length !== bytecodes.length) {
    return false;
  }

  logger(
    "defer-pops",
    1,
    () =>
      `${func.name}: Deferred pops in func ${func.name ?? "??"} block ${offsetToString(block.offset)}`
  );
  if (wouldLog("defer-pops", 5)) {
    void log(blockToString({ ...block, bytecodes: emitted }, context));
  }

  block.bytecodes = emitted;
  return true;
}
