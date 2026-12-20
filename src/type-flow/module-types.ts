import {
  diagnostic,
  formatAstLongLines,
  mergeDiagnostics,
  popRootNode,
  pushRootNode,
} from "../api";
import { RootStateNode } from "../control-flow";
import { buildTypeInfo } from "../type-flow";
import { ProgramStateAnalysis, ProgramStateNode } from "../optimizer-types";
import { couldBeWeak } from "./could-be";
import {
  DependencyFlags,
  DependencyMap,
  InterpState,
  TypeMap,
  evaluate,
} from "./interp";
import { subtypeOf } from "./sub-type";
import { cloneType, display } from "./types";
import { log } from "../logger";
import { unionInto } from "./union-type";

export async function analyze_module_types(state: ProgramStateAnalysis) {
  if (
    !state.config?.propagateTypes ||
    !state.config.trustDeclaredTypes ||
    state.config.checkTypes === "OFF"
  ) {
    return null;
  }
  const typeChecker =
    state.config.strictTypeCheck?.toLowerCase() === "on"
      ? subtypeOf
      : couldBeWeak;
  const checkTypes = state.config?.checkTypes || "WARNING";

  const savedDiagnostics = state.diagnostics;
  state.diagnostics = {};
  const diagnosticMap = new Map<RootStateNode, typeof state.diagnostics>();

  const rootList: RootStateNode[] = [
    state.stack[0].sn as ProgramStateNode,
    ...state.allModules,
    ...state.allClasses,
  ].filter((sn) => sn.productMask !== 0n);
  const modulesSet = new Set<RootStateNode>(rootList);

  const typeMap: TypeMap = new Map();
  const moduleMap = new Map<RootStateNode["node"], InterpState>();
  const dependencies = new Map<RootStateNode, DependencyMap>();
  const updateDeps = (istate: InterpState, module: RootStateNode) => {
    istate.dependencies?.forEach((flags, other) => {
      if (other === module) return;
      const depMap = dependencies.get(other);
      if (depMap) {
        depMap.set(module, (depMap.get(module) ?? 0) | flags);
      } else {
        dependencies.set(other, new Map([[module, flags]]));
      }
    });
  };

  const processOne = async (
    module: RootStateNode,
    moduleNode: NonNullable<RootStateNode["node"]>
  ) => {
    const { istate } = buildTypeInfo(state, module, moduleNode, false);
    await log();
    if (istate?.typeMap) {
      moduleMap.set(moduleNode, istate);
      updateDeps(istate, module);
    }
    return istate?.typeMap;
  };
  const processModule = async (module: RootStateNode) => {
    if (module.nodes) {
      let moduleTypeMap: TypeMap | undefined;
      for (const moduleNode of module.nodes.keys()) {
        const nodeTypeMap = await processOne(module, moduleNode);
        if (nodeTypeMap) {
          if (!moduleTypeMap) {
            moduleTypeMap = nodeTypeMap;
          } else {
            for (const [n, t] of nodeTypeMap) {
              const old = moduleTypeMap.get(n);
              if (!old) {
                moduleTypeMap.set(n, cloneType(t));
              } else {
                unionInto(old, t);
              }
            }
          }
        }
      }
      return moduleTypeMap;
    } else {
      return await processOne(module, module.node!);
    }
  };
  for (const module of modulesSet) {
    modulesSet.delete(module);
    diagnosticMap.delete(module);
    // buildTypeInfo creates a cloned state for its own use, so pre-set diagnostics here.
    state.diagnostics = {};
    const moduleTypeMap = await processModule(module);
    // use for loop to avoid adding empty diagnostics to the map
    for (const _key in state.diagnostics) {
      diagnosticMap.set(module, state.diagnostics);
      break;
    }
    let changes = false;
    let promise: Promise<unknown> | null = null;
    moduleTypeMap?.forEach((value, key) => {
      const old = typeMap.get(key);
      if (!old) {
        changes = true;
      } else if (!subtypeOf(value, old)) {
        if (promise) return;
        promise = formatAstLongLines(key).then((nodeStr) => {
          throw new Error(
            `New type for ${nodeStr} was not a subtype. Old: ${display(
              old
            )} vs New: ${display(value)}`
          );
        });
      } else if (!changes && !subtypeOf(old, value)) {
        changes = true;
      }
      typeMap.set(key, value);
    });
    promise && (await promise);
    if (changes) {
      const depMap = dependencies.get(module);
      depMap?.forEach((flags, other) => {
        if (flags & DependencyFlags.Type) {
          modulesSet.add(other);
        }
      });
    }
  }

  const evaluateOne = (
    root: RootStateNode,
    node: NonNullable<RootStateNode["node"]>
  ) => {
    const is = moduleMap.get(node);
    const { istate, funcInfoChanged } = is
      ? { istate: is, funcInfoChanged: false }
      : buildTypeInfo(state, root, node, false);
    if (istate) {
      istate.typeChecker = typeChecker;
      istate.checkTypes = checkTypes;
      const saved = istate.state.stack;
      istate.state.stack = pushRootNode(istate.state, root, node);
      evaluate(istate, node);
      popRootNode(istate.state.stack, root, node);
      istate.state.stack = saved;
      istate.typeMap?.forEach((value, key) => typeMap.set(key, value));
      updateDeps(istate, root);
    }
    return funcInfoChanged;
  };

  const { usedFuncs = [], deadFuncs = [] } = Object.groupBy(
    Iterator.from(Object.values(state.allFunctions)).flatMap((f) => f),
    (f) => (f.productMask !== 0n ? "usedFuncs" : "deadFuncs")
  );
  rootList.push(...usedFuncs);
  const allModules = new Set(rootList);
  for (const root of allModules) {
    allModules.delete(root);
    diagnosticMap.delete(root);
    // evaluateOne creates a cloned state, so we need to ensure that
    // state.diagnostics has been set
    state.diagnostics = {};
    const changes = root.nodes
      ? root.nodes
          .keys()
          .reduce((changes, node) => evaluateOne(root, node) || changes, false)
      : evaluateOne(root, root.node!);
    // use a for loop to avoid adding empty maps to diagnosticMap
    for (const _key in state.diagnostics) {
      diagnosticMap.set(root, state.diagnostics);
      break;
    }
    if (changes) {
      const depMap = dependencies.get(root);
      depMap?.forEach((flags, other) => {
        if (flags & DependencyFlags.Info) {
          allModules.add(other);
        }
      });
    }
  }

  state.diagnostics = savedDiagnostics;
  diagnosticMap.forEach((diagnostics) => mergeDiagnostics(state, diagnostics));
  deadFuncs.forEach((func) => {
    diagnostic(
      state,
      func.node,
      "This code is not included in any build",
      "UNNECESSARY"
    );
  });
  return typeMap;
}
