import { formatAstLongLines, popRootNode, pushRootNode } from "../api";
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

  const rootList: RootStateNode[] = [
    state.stack[0].sn as ProgramStateNode,
    ...state.allModules,
    ...state.allClasses,
  ];
  const modulesSet = new Set<RootStateNode>(rootList);

  const typeMap: TypeMap = new Map();
  const moduleMap = new Map<RootStateNode["node"], InterpState>();
  const dependencies = new Map<RootStateNode, DependencyMap>();

  const processOne = async (
    module: RootStateNode,
    moduleNode: NonNullable<RootStateNode["node"]>
  ) => {
    const istate = buildTypeInfo(state, module, moduleNode, false);
    await log();
    if (istate?.typeMap) {
      moduleMap.set(moduleNode, istate);
      istate.dependencies?.forEach((flags, other) => {
        if (other === module) return;
        const depMap = dependencies.get(other);
        if (depMap) {
          depMap.set(module, (depMap.get(module) ?? 0) | flags);
        } else {
          dependencies.set(other, new Map([[module, flags]]));
        }
      });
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
    const moduleTypeMap = await processModule(module);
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
    const istate =
      moduleMap.get(node) ?? buildTypeInfo(state, root, node, false);
    if (istate) {
      istate.typeChecker = typeChecker;
      istate.checkTypes = checkTypes;
      const saved = istate.state.stack;
      istate.state.stack = pushRootNode(istate.state, root, node);
      evaluate(istate, node);
      popRootNode(istate.state.stack, root, node);
      istate.state.stack = saved;
      istate.typeMap?.forEach((value, key) => typeMap.set(key, value));
    }
  };

  rootList.push(...Object.values(state.allFunctions).flat());
  for (const root of rootList) {
    if (root.nodes) {
      root.nodes.keys().forEach((node) => evaluateOne(root, node));
    } else {
      evaluateOne(root, root.node!);
    }
  }
  return typeMap;
}
