import {
  LiteralIntegerRe,
  default as MonkeyC,
  mctree,
  serializeMonkeyC,
} from "@markw65/prettier-plugin-monkeyc";
import * as fs from "fs/promises";
import * as Prettier from "prettier";
import { getLiteralNode, getNodeValue, hasProperty, traverseAst } from "./ast";
import { isSubclassOf } from "./class-utils";
import { RootStateNode } from "./control-flow";
import { unhandledType } from "./data-flow";
import { JungleResourceMap } from "./jungles";
import { analyze } from "./mc-rewrite";
import { negativeFixups } from "./negative-fixups";
import {
  ClassStateNode,
  Diagnostic,
  DiagnosticInfo,
  DiagnosticType,
  EnumStateNode,
  FunctionInfo,
  FunctionStateNode,
  ImportUsing,
  LookupDefinition,
  LookupResult,
  ModuleStateNode,
  PreDiagnostic,
  ProductInfo,
  ProgramState,
  ProgramStateAnalysis,
  ProgramStateLive,
  ProgramStateNode,
  ProgramStateStack,
  StateNode,
  StateNodeAttributes,
  StateNodeDecl,
  StateNodeDecls,
  TypedefStateNode,
  VariableStateNode,
} from "./optimizer-types";
import { getMaskForProduct, getOneProductMask } from "./product-helpers";
import { add_resources_to_ast, visit_resources } from "./resources";
import { getSdkPath, xmlUtil } from "./sdk-util";
import { TypeMap } from "./type-flow/interp";
import {
  ExactOrUnion,
  getStateNodeDeclsFromType,
  getStateNodeDeclsWithExactFromType,
  typeFromLiteral,
} from "./type-flow/types";
import { log, logPromise, pushUnique, sameArrays } from "./util";

export {
  generateClassListFromMask,
  getClassListFromMask,
  isSubclassOf,
  isSuperclassOf,
} from "./class-utils";
export { visitReferences, visitorNode } from "./visitor";
export { hasProperty, traverseAst, visit_resources };

export function parseSdkVersion(version: string | undefined): number {
  if (!version) return 0;
  const match = version.match(/^(\d+)[._](\d+)[._](\d+)$/);
  if (!match) return 0;

  return (
    parseInt(match[1], 10) * 1000000 +
    parseInt(match[2], 10) * 1000 +
    parseInt(match[3], 10)
  );
}

export function checkCompilerVersion(version: string, sdkVer: number) {
  const match = version.match(
    /^(\d+[._]\d+[._]\d+)?([-_])?(\d+[._]\d+[._]\d+)?$/
  );
  if (
    !match ||
    (match[1] && match[3] && !match[2]) ||
    (!match[1] && !match[3])
  ) {
    return undefined;
  }
  const v1 = parseSdkVersion(match[1]);
  const v2 = parseSdkVersion(match[3]);
  if (v1) {
    if (v2) {
      return v1 <= sdkVer && sdkVer <= v2;
    }
    if (match[2]) {
      return v1 <= sdkVer;
    }
    return v1 === sdkVer;
  }
  return sdkVer <= v2;
}

export function getStateNodesForName(
  state: ProgramStateAnalysis,
  name: string
) {
  const possible =
    hasProperty(state.allDeclarations, name) && state.allDeclarations[name];
  if (!possible) return null;
  const { productMask } = state.top();
  if (productMask == null) return possible;
  const filtered = possible.filter(
    (sn) => sn.productMask == null || (sn.productMask & productMask) !== 0n
  );

  return filtered.length ? filtered : null;
}

function initProgramNode(state: ProgramStateLive, node: mctree.Program) {
  if (state.stack.length !== 1) {
    throw new Error("Unexpected stack length for Program node");
  }
  if (state.productInfo) {
    const source = node.loc?.source;
    const productMask =
      (source && state.fnMap?.[source]?.productMask) || state.productMask!;
    const top = state.stack[0];
    top.productMask = productMask;
    top.sn.productMask = (top.sn.productMask ?? 0n) | productMask;
  }
  state.stack[0].sn.node = node;
}

export function pushRootNode(
  state: ProgramStateAnalysis,
  root: RootStateNode,
  rootNode: NonNullable<RootStateNode["node"]>
) {
  if (root.type === "Program") {
    initProgramNode(state, rootNode as mctree.Program);
    return state.stack.slice();
  }
  const stack = (
    root.nodes ? root.nodes.get(rootNode as mctree.Program) : root.stack
  )?.slice();
  if (!stack) throw new Error("Missing stack for ${root.fullName}");

  const top = stack.at(-1)!;
  const sn =
    top?.sn?.decls?.[root.name]?.find(
      (sn): sn is RootStateNode =>
        sn.type === root.type && (root.nodes != null || sn.node === root.node)
    ) ?? state.nestedClasses[root.name]?.find((d) => d.node === root.node);
  if (!sn) {
    throw new Error(`Invalid stack for node ${root.fullName}`);
  }
  if (root.nodes) {
    sn.node = rootNode;
  }
  const parentMask = top?.productMask;
  const productMask =
    parentMask != null
      ? computeProductMask(root.node, state, parentMask)
      : undefined;

  stack.push({ sn, productMask });
  return stack;
}

export function popRootNode(
  stack: ProgramStateStack,
  root: RootStateNode,
  rootNode: RootStateNode["node"]
) {
  if (root.type === "Program") return;
  if (stack.at(-1)?.sn.node !== rootNode) {
    throw new Error(`Invalid stack for node ${root.fullName}`);
  }
  stack.pop();
}

// Extract all enum values from api.mir
export async function getApiMapping(
  state?: ProgramState,
  resourcesMap?: Record<string, JungleResourceMap>,
  manifestXML?: xmlUtil.Document
): Promise<ProgramStateNode> {
  // get the path to the currently active sdk
  const parser = MonkeyC.parsers.monkeyc;

  const sdk = await getSdkPath(state?.config);
  if (state) {
    state.sdk = sdk;
    const match = state.sdk?.match(/-(\d+\.\d+\.\d+)/);
    if (match) {
      state.sdkVersion = parseSdkVersion(match[1]);
    }
  }

  const api = (await fs.readFile(`${sdk}bin/api.mir`))
    .toString()
    .replace(/\r\n/g, "\n")
    .replace(/^(\s*static)?\s*<init>\s*\{\s*\}\s*?\n/gm, "")
    .replace(/^(\s*type)\s/gm, "$1def ");

  const ast = parser.parse(api, {
    filepath: "api.mir",
  } as Prettier.ParserOptions<mctree.Node>) as mctree.Program;

  if (resourcesMap) {
    const rezAst: mctree.Program = state
      ? state.rezAst || { type: "Program", body: [] }
      : ast;
    add_resources_to_ast(state, rezAst, resourcesMap, manifestXML);
    if (state) {
      state.rezAst = rezAst;
      state.manifestXML = manifestXML;
    }
  }
  const result = await collectNamespaces(ast, state);
  if (state && state.rezAst) {
    await collectNamespaces(state.rezAst, state);
  }
  negativeFixups.forEach((fixup) => {
    const vs = fixup.split(".").reduce((state: StateNodeDecl, part) => {
      const decls = isStateNode(state) && state.decls?.[part];
      if (!Array.isArray(decls) || decls.length !== 1 || !decls[0]) {
        throw `Failed to find and fix negative constant ${fixup}`;
      }
      return decls[0];
    }, result);
    const value = isStateNode(vs) ? vs.node : vs;
    if (
      !value ||
      (value.type !== "EnumStringMember" &&
        (value.type !== "VariableDeclarator" || value.kind !== "const"))
    ) {
      throw `Negative constant ${fixup} did not refer to a constant`;
    }
    const init = getLiteralNode(value.init);
    if (!init || init.type !== "Literal") {
      throw `Negative constant ${fixup} was not a Literal`;
    }
    if (typeof init.value !== "number") {
      void log(`Negative fixup ${fixup} was not a number!`);
    } else if (init.value > 0) {
      init.value = -init.value;
      init.raw = "-" + init.raw;
    } else {
      // log(`Negative fixup ${fixup} was already negative!`);
    }
  });
  return result;
}

export function isStateNode(node: { type: string }): node is StateNode {
  return hasProperty(node, "node");
}

export function variableDeclarationName(
  node: mctree.TypedIdentifier | mctree.InstanceofIdentifier
) {
  return ("left" in node ? node.left : node).name;
}

type DeclKind = "decls" | "type_decls";

function stateNodeAttrs(attrs: mctree.FunctionDeclaration["attrs"]) {
  const flags =
    attrs && attrs.access
      ? attrs.access.reduce((cur, attr) => {
          switch (attr) {
            case "static":
              return cur | StateNodeAttributes.STATIC;
            case "public":
              return cur | StateNodeAttributes.PUBLIC;
            case "protected":
              return cur | StateNodeAttributes.PROTECTED;
            case "hidden":
              return cur | StateNodeAttributes.PROTECTED;
            case "private":
              return cur | StateNodeAttributes.PRIVATE;
            default:
              return cur;
          }
        }, 0)
      : 0;

  return flags;
}

function lookupToStateNodeDecls(results: LookupDefinition[]) {
  return results.reduce<StateNodeDecl[] | null>(
    (result, current) =>
      current.results.length
        ? result
          ? result.concat(current.results)
          : current.results
        : result,
    null
  );
}

function filteredStateNodeDeclMask(
  state: ProgramStateLive,
  sn: StateNodeDecl,
  mask: bigint
) {
  if (!isStateNode(sn)) {
    if (sn.type !== "EnumStringMember") {
      return mask;
    }
    const enumDecl = state.enumMap?.get(sn);
    if (!enumDecl) {
      return mask;
    }
    if (enumDecl.productMask !== sn.productMask) {
      throw new Error(
        `Enum product mask mismatch: enum ${enumDecl.fullName} { ${sn.id.name} }`
      );
    }
    sn = enumDecl;
  }
  return sn.productMask == null ? mask : sn.productMask & mask;
}

type CheckOneReturn = {
  results: StateNodeDecl[] | null | false;
} & (
  | {
      maybeMissingMask?: never;
      definitelyMissingMask?: never;
    }
  | {
      maybeMissingMask: bigint;
      definitelyMissingMask: bigint;
    }
);

function collectDerivedDecls(
  state: ProgramStateLive,
  ns: StateNode,
  allowDerived: boolean,
  decls: DeclKind,
  name: string,
  mask: bigint | undefined,
  maybeMissingMask: bigint | undefined,
  result: StateNodeDecl[] | null | false
): CheckOneReturn {
  // Only instance value declarations participate in runtime subclass dispatch
  if (
    !allowDerived ||
    decls !== "decls" ||
    ns.type !== "ClassDeclaration" ||
    !ns.descendantClassMask ||
    !hasProperty(state.allDeclarations, name)
  ) {
    return {
      results: result,
      maybeMissingMask,
      definitelyMissingMask: maybeMissingMask,
    } as CheckOneReturn;
  }
  const cls = ns;

  let out: StateNodeDecl[] | undefined;
  const owners = state.allDeclarations[name];
  let definitelyMissingMask = maybeMissingMask;

  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i];
    if (
      owner.type !== "ClassDeclaration" ||
      owner === cls ||
      !isSubclassOf(owner, cls)
    ) {
      continue;
    }

    if (
      mask != null &&
      owner.productMask != null &&
      (owner.productMask & mask) === 0n
    ) {
      continue;
    }

    const memberDecls = owner.decls?.[name];
    if (!memberDecls) continue;

    for (let j = 0; j < memberDecls.length; j++) {
      const decl = memberDecls[j];
      if (
        isStateNode(decl) &&
        decl.attributes &
          (StateNodeAttributes.STATIC | StateNodeAttributes.PRIVATE)
      ) {
        continue;
      }
      if (mask != null) {
        const extra = filteredStateNodeDeclMask(state, decl, mask);
        if (extra === 0n) {
          continue;
        }
        if (definitelyMissingMask != null) {
          definitelyMissingMask &= ~extra;
        }
      }

      if (!out) {
        out = Array.isArray(result) ? result.slice() : [];
      }
      if (!out.includes(decl)) {
        out.push(decl);
      }
    }
  }

  const found = out ?? result;
  return {
    results: found,
    maybeMissingMask,
    definitelyMissingMask,
  } as CheckOneReturn;
}

function collectMatchingDecls(
  state: ProgramStateLive,
  candidates: StateNodeDecl[],
  mask: bigint,
  out: StateNodeDecl[]
): bigint {
  let rem = mask;
  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i];
    const overlap = filteredStateNodeDeclMask(state, item, rem);
    if (overlap !== 0n) {
      out.push(item);
      rem ^= overlap;
      if (rem === 0n) return 0n;
    }
  }
  return rem;
}

function checkOneUnmaskedSuper(
  cls: ClassStateNode,
  decls: DeclKind,
  name: string
): StateNodeDecl[] | null {
  if (!cls.superClass || cls.superClass === true) {
    return null;
  }
  return cls.superClass.reduce<StateNodeDecl[] | null>((result, sup) => {
    const sdecls = sup[decls];
    const next = hasProperty(sdecls, name)
      ? sdecls[name]
      : checkOneUnmaskedSuper(sup, decls, name);
    return next ? (result ? result.concat(next) : next) : result;
  }, null);
}

function lookupInContext(
  state: ProgramStateLive,
  decls: DeclKind,
  node: mctree.Identifier,
  ns: ClassStateNode | ModuleStateNode
) {
  const [, lkup] = lookupHelper(
    state,
    decls,
    node,
    null,
    ns.stack,
    false,
    true,
    undefined
  );
  return lkup && lookupToStateNodeDecls(lkup);
}

function checkOneUnmaskedScopes(
  state: ProgramStateLive,
  ns: ClassStateNode,
  decls: DeclKind,
  node: mctree.Identifier
): StateNodeDecl[] | null {
  const result = lookupInContext(state, decls, node, ns);
  if (result) return result;
  if (!ns.superClass || ns.superClass === true) {
    return null;
  }
  return ns.superClass.reduce<StateNodeDecl[] | null>((result, sup) => {
    const next = checkOneUnmaskedScopes(state, sup, decls, node);
    return next ? (result ? result.concat(next) : next) : result;
  }, null);
}

function checkOne(
  state: ProgramStateLive,
  ns: StateNode,
  decls: DeclKind,
  node: mctree.Identifier,
  mask: bigint | undefined,
  allowDerived: boolean
): CheckOneReturn {
  const ndecls = ns[decls];

  // Unmasked fast path (single-product build or non-product-scoped lookup)
  if (mask == null) {
    if (hasProperty(ndecls, node.name)) {
      return { results: ndecls[node.name] };
    }
    if (ns.type === "ClassDeclaration") {
      return collectDerivedDecls(
        state,
        ns,
        allowDerived,
        decls,
        node.name,
        mask,
        mask,
        // First check if its defined in any super class
        checkOneUnmaskedSuper(ns, decls, node.name) ||
          // Then check if its visible at the point of declaration of the class or
          // any superclass
          checkOneUnmaskedScopes(state, ns, decls, node) ||
          false
      );
    }
    const found =
      ns.type === "ModuleDeclaration"
        ? lookupInContext(state, decls, node, ns) || false
        : null;
    return { results: found };
  }

  if (mask === 0n) {
    return {
      results:
        ns.type === "ClassDeclaration" || ns.type === "ModuleDeclaration"
          ? false
          : null,
    };
  }

  const found: StateNodeDecl[] = [];
  let remaining = mask;

  /**
   * With masking, we're analyzing multiple products at the same time. When we
   * see a declaration, it may not cover all the products that applied at the
   * current point in the program. In that case we have to continue the search
   * and add any further declarations that apply to those "missed" products.
   *
   * This can get messy fast, so start with a fast path that assumes a linear
   * search, and bails as soon as it finds declarations across all required
   * products
   */

  if (hasProperty(ndecls, node.name)) {
    remaining = collectMatchingDecls(
      state,
      ndecls[node.name],
      remaining,
      found
    );
    if (remaining === 0n) {
      return collectDerivedDecls(
        state,
        ns,
        allowDerived,
        decls,
        node.name,
        mask,
        0n,
        found
      );
    }
  }

  if (ns.type === "ModuleDeclaration") {
    // relatively simple. Its always linear, so just search outwards towards the
    // global scope.
    const modStack = ns.stack;
    if (modStack) {
      for (let j = modStack.length; j-- && remaining !== 0n;) {
        const scopeNode = modStack[j].sn;
        if (
          scopeNode.type !== "ModuleDeclaration" &&
          scopeNode.type !== "Program"
        ) {
          throw new Error(
            `Unexpected ${scopeNode.type} in enclosing module stack for ${ns.fullName}`
          );
        }
        const sdecls = scopeNode[decls];
        if (hasProperty(sdecls, node.name)) {
          remaining = collectMatchingDecls(
            state,
            sdecls[node.name],
            remaining,
            found
          );
        }
      }
    }
  }

  if (ns.type !== "ClassDeclaration") {
    const maybeMissingMask = remaining;
    return {
      results: found.length
        ? found
        : ns.type === "ModuleDeclaration"
          ? false
          : null,
      maybeMissingMask,
      definitelyMissingMask: maybeMissingMask,
    };
  }

  // Try a linear walk of the class hierarchy to avoid all the ancilliary
  // mechanisms for walking the DAG
  const visitedClasses: ClassStateNode[] = [ns];
  const fallthroughMasks: bigint[] = [remaining];

  let cur: ClassStateNode | undefined = ns;
  let curMask = remaining;

  while (cur !== undefined && curMask !== 0n && remaining !== 0n) {
    const sup: true | ClassStateNode[] | undefined = cur.superClass;
    if (!sup || sup === true) break;

    if (sup.length === 1) {
      const next: ClassStateNode = sup[0];
      const nextDecls = next[decls];
      if (hasProperty(nextDecls, node.name)) {
        const before = curMask;
        curMask = collectMatchingDecls(
          state,
          nextDecls[node.name],
          curMask,
          found
        );
        remaining ^= before ^ curMask;
      }
      if (curMask !== 0n) {
        visitedClasses.push(next);
        fallthroughMasks.push(curMask);
      }
      cur = next;
    } else {
      // It's a true DAG: resolve in topological order so shared ancestors
      // are visited once with merged unresolved masks.
      remaining = walkBranchingSuperDag(
        state,
        cur,
        curMask,
        remaining,
        decls,
        node.name,
        found,
        visitedClasses,
        fallthroughMasks
      );
      break;
    }
  }

  if (remaining === 0n) {
    return collectDerivedDecls(
      state,
      ns,
      allowDerived,
      decls,
      node.name,
      mask,
      0n,
      found
    );
  }

  // Not everything was covered, so search each superClass's context
  const searchedScopes = new Map<StateNode, bigint>();

  for (let i = 0; i < visitedClasses.length && remaining !== 0n; i++) {
    let active = fallthroughMasks[i] & remaining;
    if (active === 0n) continue;

    const clsStack = visitedClasses[i].stack;
    if (!clsStack) continue;

    // Walk enclosing scopes outward
    for (let j = clsStack.length; j-- && active !== 0n;) {
      const scopeNode = clsStack[j].sn;
      if (
        scopeNode.type !== "ModuleDeclaration" &&
        scopeNode.type !== "Program"
      ) {
        throw new Error(
          `Unexpected ${scopeNode.type} in enclosing class stack for ${visitedClasses[i].fullName}`
        );
      }

      const seen = searchedScopes.get(scopeNode);
      let toSearch = active;
      if (seen !== undefined) {
        const overlap = toSearch & seen;
        if (overlap !== 0n) {
          toSearch ^= overlap;
        }
      }
      if (toSearch === 0n) continue;

      searchedScopes.set(
        scopeNode,
        seen === undefined ? toSearch : seen | toSearch
      );

      const sdecls = scopeNode[decls];
      if (hasProperty(sdecls, node.name)) {
        const after = collectMatchingDecls(
          state,
          sdecls[node.name],
          toSearch,
          found
        );
        const resolved = toSearch ^ after;
        if (resolved !== 0n) {
          active ^= resolved;
          remaining ^= resolved;
        }
      }
    }
  }

  return collectDerivedDecls(
    state,
    ns,
    allowDerived,
    decls,
    node.name,
    mask,
    remaining,
    found.length ? found : false
  );
}

function walkBranchingSuperDag(
  state: ProgramStateLive,
  branchRoot: ClassStateNode,
  rootMask: bigint,
  remaining: bigint,
  decls: DeclKind,
  name: string,
  found: StateNodeDecl[],
  visitedClasses: ClassStateNode[],
  fallthroughMasks: bigint[]
): bigint {
  // Pass 1: Discover reachable super-classes and count in-degrees
  const inDegree = new Map<ClassStateNode, number>();
  const stack: ClassStateNode[] = [branchRoot];
  inDegree.set(branchRoot, 0);

  while (stack.length > 0) {
    const cls = stack.pop()!;
    const sup = cls.superClass;
    if (!sup || sup === true) continue;
    for (let i = 0; i < sup.length; i++) {
      const base = sup[i];
      if (base.productMask != null && (base.productMask & rootMask) === 0n) {
        continue;
      }
      const prev = inDegree.get(base);
      if (prev === undefined) {
        inDegree.set(base, 1);
        stack.push(base);
      } else {
        inDegree.set(base, prev + 1);
      }
    }
  }

  // Pass 2: Topological propagation so shared ancestors are visited once
  const incoming = new Map<ClassStateNode, bigint>();
  incoming.set(branchRoot, rootMask);

  const ready: ClassStateNode[] = [branchRoot];
  let head = 0;

  while (head < ready.length) {
    const cls = ready[head++];
    let mask = incoming.get(cls) ?? 0n;

    if (cls !== branchRoot && mask !== 0n) {
      const cdecls = cls[decls];
      if (hasProperty(cdecls, name)) {
        const before = mask;
        mask = collectMatchingDecls(state, cdecls[name], mask, found);
        remaining ^= before ^ mask;
      }
      if (mask !== 0n) {
        visitedClasses.push(cls);
        fallthroughMasks.push(mask);
      }
    }

    const sup = cls.superClass;
    if (!sup || sup === true) continue;

    for (let i = 0; i < sup.length; i++) {
      const base = sup[i];
      const deg = inDegree.get(base);
      if (deg === undefined) continue;

      if (mask !== 0n) {
        const pass = base.productMask == null ? mask : base.productMask & mask;
        if (pass !== 0n) {
          const prev = incoming.get(base);
          incoming.set(base, prev === undefined ? pass : prev | pass);
        }
      }

      if (deg === 1) {
        ready.push(base);
      } else {
        inDegree.set(base, deg - 1);
      }
    }
  }

  return remaining;
}

function sameStateNodeDecl(a: StateNodeDecl | null, b: StateNodeDecl | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!isStateNode(a) || a.type !== b.type) return false;
  return (
    a.node === b.node ||
    a.type === "Program" ||
    (a.type === "ModuleDeclaration" && a.fullName === b.fullName)
  );
}

function sameLookupDefinition(a: LookupDefinition, b: LookupDefinition) {
  return (
    // sameStateNodeDecl(a.parent, b.parent) &&
    sameArrays(a.results, b.results, (ar, br) => sameStateNodeDecl(ar, br))
  );
}

export function sameLookupResult(a: LookupDefinition[], b: LookupDefinition[]) {
  return sameArrays(a, b, sameLookupDefinition);
}

export function declKey(decl: StateNodeDecl) {
  return isStateNode(decl)
    ? decl.type === "ModuleDeclaration"
      ? decl.fullName
      : decl.node
    : decl;
}

export function lookupResultContains(
  a: LookupDefinition[],
  b: LookupDefinition[]
) {
  if (!b.length) return false;
  const bs = new Set(b.flatMap((bdef) => bdef.results.map(declKey)));
  return a.some((adef) => adef.results.some((adecl) => bs.has(declKey(adecl))));
}

export function isLookupCandidate(node: mctree.MemberExpression) {
  return node.computed
    ? node.property.type === "UnaryExpression" &&
        node.property.operator === ":" &&
        node.property.argument
    : node.property.type === "Identifier" && node.property;
}

export function lookupNext(
  state: ProgramStateLive,
  results: LookupDefinition[],
  decls: DeclKind,
  property: mctree.Identifier,
  productMask?: bigint | undefined
) {
  return results.reduce<LookupDefinition[] | null>((current, lookupDef) => {
    const items: { parent: StateNode; results: StateNodeDecl[] }[] = [];
    const addToItems = (sns: StateNodeDecl[]) =>
      sns.forEach((module) => {
        if (!isStateNode(module)) {
          if (module.type !== "EnumStringMember") return;
          if (!module.init) {
            addToItems(lookupByFullName(state, "Toybox.Lang.Number"));
            return;
          }
          if (module.init.type === "Literal") {
            const [, type] = getNodeValue(module.init);
            switch (type) {
              case "Null":
                break;
              case "Boolean":
              case "Char":
              case "Double":
              case "Float":
              case "Long":
              case "Number":
              case "String":
                addToItems(lookupByFullName(state, `Toybox.Lang.${type}`));
                break;
              default:
                unhandledType(type);
            }
            return;
          }
          [
            "Boolean",
            "Char",
            "Double",
            "Float",
            "Long",
            "Number",
            "String",
          ].forEach((type) =>
            addToItems(lookupByFullName(state, `Toybox.Lang.${type}`))
          );
          return;
        }
        if (module.type === "VariableDeclarator" && module.resolvedType) {
          const decls = lookupFromObjectType(
            state as ProgramStateAnalysis,
            module.resolvedType,
            "decls",
            property,
            productMask
          );
          if (decls) {
            addToItems(decls.flatMap((decl) => decl.results));
            return;
          }
        }
        const { results, ...rest } = checkOne(
          state,
          module,
          decls,
          property,
          productMask && filteredStateNodeDeclMask(state, module, productMask),
          false
        );
        if (results) {
          items.push({ parent: module, results, ...rest });
        }
      });
    addToItems(lookupDef.results);

    if (!items.length) return current;
    return current ? current.concat(items) : items;
  }, null);
}
/**
 *
 * @param state    - The ProgramState
 * @param decls    - The field to use to look things up. either "decls" or "type_decls"
 * @param node     - The node to lookup
 * @param name     - Overrides the name of the node.
 * @param stack    - if provided, use this stack, rather than the current
 *                   state.stack for the lookup
 * @param nonlocal - when true, a plain identifier will be looked up as a
 *                   non-local. This is needed when looking up a callee.
 *                   If the callee is a MemberExpression, the flag is ignored.
 * @returns
 *  - [string, LookupDefinition[]] - if the lookup succeeds
 *  - [false, false] - if the lookup fails, but its not an error because its not the kind of expression we can lookup
 *  - [null, null] - if the lookup fails unexpectedly.
 */
function lookupHelper(
  state: ProgramStateLive,
  decls: DeclKind,
  node: mctree.Node,
  name: string | null | undefined,
  maybeStack: ProgramStateStack | null | undefined,
  nonlocal: boolean | undefined,
  ignoreImports: boolean | undefined,
  productMask: bigint | undefined
): LookupResult {
  const stack = maybeStack || state.stack;
  switch (node.type) {
    case "MemberExpression": {
      const property = isLookupCandidate(node);
      if (!property) break;
      let result;
      if (node.object.type === "ThisExpression") {
        [, result] = lookupHelper(
          state,
          decls,
          node.property,
          name,
          stack,
          true,
          true,
          productMask
        );
      } else {
        const [, results] = lookupHelper(
          state,
          decls,
          node.object,
          name,
          stack,
          false,
          false,
          productMask
        );
        if (results === false) break;
        if (!results) return [null, null];
        result = lookupNext(state, results, decls, property, productMask);
        if (
          !result &&
          results.some((ld) =>
            ld.results.some(
              (sn) =>
                sn.type === "VariableDeclarator" ||
                sn.type === "Identifier" ||
                sn.type === "BinaryExpression" ||
                (sn.type === "ClassDeclaration" &&
                  property.name === "initialize")
            )
          )
        ) {
          // - Variables, and formal parameters would require type tracking
          //   which we don't yet do
          // - Its ok to call an undeclared initialize method.
          // Report them all as "expected failures".
          return [false, false];
        }
      }
      if (!result) return [null, null];
      return [name || property.name, result];
    }
    case "ThisExpression": {
      for (let i = stack.length; ;) {
        const si = stack[--i].sn;
        if (
          si.type === "ModuleDeclaration" ||
          si.type === "ClassDeclaration" ||
          !i
        ) {
          return [
            name || (si.name as string),
            [{ parent: i ? stack[i - 1].sn : null, results: [si] }],
          ];
        }
      }
    }
    case "Identifier": {
      if (node.name === "$") {
        return [name || node.name, [{ parent: null, results: [stack[0].sn] }]];
      }
      let inStatic = false;
      let checkedImports = ignoreImports;
      let imports = null;
      for (let i = stack.length; i--;) {
        const si = stack[i].sn;
        switch (si.type) {
          case "ClassDeclaration":
            if (inStatic && state.config?.enforceStatic !== "NO") {
              inStatic = false;
              if (hasProperty(si[decls], node.name)) {
                const r = si[decls][node.name].filter((s) => {
                  switch (s.type) {
                    case "FunctionDeclaration":
                    case "VariableDeclarator":
                    case "ClassDeclaration":
                      // In theory we should include EnumStringMember here too, but
                      // without adding an attributes field to EnumStringMember,
                      // or turning it into a StateNodeDecl, we don't know whether
                      // its static or not. But thats ok, because the optimizer
                      // will replace its use with its value, so the optimized
                      // code *will* work anyway.
                      return s.attributes & StateNodeAttributes.STATIC;
                    default:
                      return true;
                  }
                });
                if (r.length) {
                  return [name || node.name, [{ parent: si, results: r }]];
                }
              }
              continue;
            }
          // fall through
          case "ModuleDeclaration":
          case "Program":
            if (!checkedImports) {
              checkedImports = true;
              const results = findUsingForNode(state, stack, i, node);
              if (results) {
                if (Array.isArray(results)) {
                  if (!imports) imports = results;
                } else {
                  return [
                    name || node.name,
                    [{ parent: si, results: [results] }],
                  ];
                }
              }
            }
            break;
          case "FunctionDeclaration":
            inStatic = !!(si.attributes & StateNodeAttributes.STATIC);
          // fall through
          default:
            if (nonlocal) continue;
            break;
        }

        const { results, ...rest } = checkOne(
          state,
          si,
          decls,
          node,
          productMask,
          !inStatic
        );
        if (results) {
          // A lookup in a Class Declaration might find something from a
          // (somewhat) unrelated module scope. In that case use that scope
          // as parent.
          const parent =
            (si.type === "ClassDeclaration" &&
              results.reduce<null | false | StateNode>((p, r) => {
                if (p === false || !isStateNode(r)) {
                  return false;
                }
                const t = r.stack?.at(-1)?.sn;
                if (
                  !t ||
                  (t.type !== "Program" && t.type !== "ModuleDeclaration")
                ) {
                  return false;
                }
                if (p != null && t !== p) {
                  return false;
                }
                return t;
              }, null)) ||
            si;
          return [name || node.name, [{ parent, results, ...rest }]];
        } else if (results === false) {
          break;
        }
      }
      if (imports) {
        if (imports.length > 1) {
          const imp = imports;
          if (state.config?.checkInvalidSymbols !== "OFF") {
            diagnostic(
              state,
              node,
              formatAstLongLines(node).then(
                (nodeStr) =>
                  `${nodeStr} is ambiguous and exists in multiple imported modules [${imp
                    .map(({ name }) => name)
                    .join(", ")}]`
              ),
              state.config?.checkInvalidSymbols || "WARNING"
            );
          } else if (
            decls !== "type_decls" &&
            state.lookupRules === "COMPILER1"
          ) {
            return [null, null];
          }
          return [name || node.name, imports.map((d) => d.decls)];
        }
        if (imports.length === 1) {
          if (decls !== "type_decls") {
            if (state.config?.checkCompilerLookupRules !== "OFF") {
              diagnostic(
                state,
                node,
                formatAstLongLines(node).then(
                  (nodeStr) =>
                    `${nodeStr} will only be found when compiled with compiler2 at -O1 or above`
                ),
                state.config?.checkCompilerLookupRules || "WARNING",
                {
                  uri: "https://github.com/markw65/monkeyc-optimizer/wiki/Compiler1-vs-Compiler2-lookup-rules",
                  message: "more info",
                }
              );
            } else if (state.lookupRules === "COMPILER1") {
              return [null, null];
            }
          }
          return [name || node.name, [imports[0].decls]];
        }
      }
      return [null, null];
    }
    case "Literal": {
      const [, type] = getNodeValue(node);
      if (type === "Null") break;

      return [
        name ?? `${node.value}`,
        [
          {
            parent: null,
            results: lookupByFullName(state, `Toybox.Lang.${type}`),
          },
        ],
      ];
    }
  }
  return [false, false];
}

function lookup(
  state: ProgramStateLive,
  decls: DeclKind,
  node: mctree.Node,
  name?: string | null | undefined,
  maybeStack?: ProgramStateStack | null,
  nonlocal?: boolean,
  ignoreImports?: boolean
): LookupResult {
  const stack = maybeStack ?? state.stack;
  return lookupHelper(
    state,
    decls,
    node,
    name,
    stack,
    nonlocal,
    ignoreImports,
    stack.at(-1)?.productMask
  );
}

export function lookupFromObjectType(
  state: ProgramStateAnalysis,
  objectType: ExactOrUnion,
  decls: DeclKind,
  property: mctree.Identifier,
  mask: bigint | undefined,
  keepAll = false
): LookupDefinition[] | null {
  const entries = getStateNodeDeclsWithExactFromType(state, objectType);
  if (!entries.length) return null;

  const items: LookupDefinition[] = [];
  for (let i = 0; i < entries.length; i++) {
    const { sn, exact } = entries[i];
    if (!isStateNode(sn)) {
      if (keepAll) items.push({ parent: null, results: [] });
      continue;
    }
    const { results, ...rest } = checkOne(
      state,
      sn,
      decls,
      property,
      mask && filteredStateNodeDeclMask(state, sn, mask),
      !exact
    );
    if (results) {
      items.push({ parent: sn, results, ...rest });
    } else if (keepAll) {
      items.push({ parent: null, results: [] });
    }
  }
  return items.length ? items : null;
}

export function lookupWithType(
  state: ProgramStateAnalysis,
  node: mctree.Node,
  typeMap: TypeMap | undefined | null,
  nonLocal = false,
  stack: ProgramStateStack | null = null
): LookupResult {
  if (!stack) stack = state.stack;
  const results = nonLocal
    ? state.lookupNonlocal(node, null, stack)
    : state.lookup(node, null, stack);
  if (results[1] || !typeMap) return results;
  if (node.type === "MemberExpression" && !node.computed) {
    const objectType = typeMap.get(node.object);
    if (!objectType) return results;
    const next = lookupFromObjectType(
      state,
      objectType,
      "decls",
      node.property,
      stack.at(-1)?.productMask
    );
    if (next) {
      return [node.property.name, next];
    }
  } else if (node.type === "Literal") {
    const type = typeFromLiteral(node);
    const results = getStateNodeDeclsFromType(state, type);
    return [node.raw, [{ parent: null, results }]];
  } else if (node.type === "UnaryExpression" && node.operator === ":") {
    return [
      node.argument.name,
      [
        {
          parent: null,
          results: lookupByFullName(state, "Toybox.Lang.Symbol") as StateNode[],
        },
      ],
    ];
  }
  return results;
}

export function handleImportUsing(
  state: ProgramStateLive,
  node: mctree.Using | mctree.ImportModule
) {
  const parent = { ...state.stack.pop()! };
  state.stack.push(parent);
  parent.usings = parent.usings ? { ...parent.usings } : {};
  const name =
    (node.type === "Using" && node.as && node.as.name) ||
    (node.id.type === "Identifier" ? node.id.name : node.id.property.name);
  const using = { node };
  parent.usings[name] = using;
  if (node.type === "ImportModule") {
    if (!parent.imports) {
      parent.imports = [using];
    } else {
      parent.imports = parent.imports.slice();
      const index = parent.imports.findIndex(
        (using) =>
          (using.node.id.type === "Identifier"
            ? using.node.id.name
            : using.node.id.property.name) === name
      );
      if (index >= 0) parent.imports.splice(index, 1);
      parent.imports.push(using);
    }
  }
}

export function computeProductMask(
  n: mctree.Node & {
    type: string;
    productMask?: bigint;
    attrs?: mctree.AttributeList;
    system?: Record<string, unknown>;
  },
  state: ProgramState,
  mask: bigint | undefined
) {
  if (!state.productInfo || mask == null) return mask;
  let m = mask;
  if (n.productMask != null) {
    m &= n.productMask;
  }
  const productInfo = state.productInfo;
  n.attrs?.attributes?.elements.forEach((e) => {
    if (e.type !== "UnaryExpression") return;
    const exclude = productInfo.excludeMap.get(e.argument.name);
    if (exclude == null) return;
    const v = m & exclude;
    if (!v) return;
    m ^= v;
  });
  const minSdkStr = (n.attrs?.system ?? n.system)?.minSdk;
  if (typeof minSdkStr === "string") {
    const minSdk = parseSdkVersion(minSdkStr);
    if (minSdk) {
      const v =
        m &
        productInfo.productMap.values().reduce((mask, v) => {
          v.ciqs.forEach((sdk, i) => {
            if (sdk < minSdk) {
              mask |= getOneProductMask(v.id + i);
            }
          });
          return mask;
        }, 0n);
      if (v) m ^= v;
    }
  }
  const override = productInfo.productOverrides.get(n);
  if (override != null) {
    m &= mask;
  }
  return m;
}

function _getSdkVersionsForProductMask(
  productInfo: ProductInfo,
  productMask: bigint
) {
  return productInfo.productMap.keys().reduce<[number, number]>(
    ([min, max], product) => {
      const device =
        (productMask & getMaskForProduct(productInfo, product)) !== 0n &&
        hasProperty(productInfo.devices, product)
          ? productInfo.devices[product]
          : null;
      device?.ciqVersions.forEach((v) => {
        const apiVer = parseSdkVersion(v);
        if (apiVer) {
          if (apiVer < min) min = apiVer;
          if (apiVer > max) max = apiVer;
        }
      });
      return [min, max];
    },
    [Infinity, 0]
  );
}

function enumFixup(
  state: ProgramStateLive,
  node: mctree.EnumDeclaration & { token?: symbol },
  currentEnum: EnumStateNode | null
) {
  if (node.token === state.token) return;
  node.token = state.token;

  const parentMask = state.top().productMask;
  const productMask = computeProductMask(node, state, parentMask);

  state.inType--;
  const { sn: parent } = state.top();
  const enumType =
    node.id && (parent.fullName + "." + node.id.name).replace(/^\$\./, "");

  const values = parent.decls || (parent.decls = {});
  let prev: number | bigint = -1;
  node.body.members.forEach((m, i) => {
    if (m.type === "Identifier") {
      if (typeof prev === "bigint") {
        prev += 1n;
      } else {
        prev += 1;
      }
      m = node.body.members[i] = {
        type: "EnumStringMember",
        loc: m.loc,
        start: m.start,
        end: m.end,
        id: m,
        init: {
          type: "Literal",
          value: prev,
          raw: prev.toString() + (typeof prev === "bigint" ? "l" : ""),
          loc: m.loc,
          start: m.start,
          end: m.end,
        },
      };
    }
    if (enumType) {
      m.enumType = enumType;
    }
    m.productMask = productMask;
    const name = m.id.name;
    const init = getLiteralNode(m.init);
    if (init) {
      if (enumType) {
        init.enumType = enumType;
      }
      m.init = init;
      if (
        init.type === "Literal" &&
        init.raw &&
        LiteralIntegerRe.test(init.raw)
      ) {
        prev = init.value as number | bigint;
      }
    }
    if (!hasProperty(values, name)) {
      values[name] = [];
    }
    if (pushUnique(values[name], m) && currentEnum) {
      if (!state.enumMap) state.enumMap = new Map();
      state.enumMap.set(m, currentEnum);
    }
    if (!hasProperty(state.index, name)) {
      state.index[name] = [];
    }
    pushUnique(state.index[name], parent);
  });
  state.inType++;
}

function stateFuncs() {
  return {
    removeNodeComments(node: mctree.Node, ast: mctree.Program) {
      if (node.start && node.end && ast.comments && ast.comments.length) {
        let low = 0,
          high = ast.comments.length;
        while (high > low) {
          const mid = (low + high) >> 1;
          if ((ast.comments[mid].start || 0) < node.start) {
            low = mid + 1;
          } else {
            high = mid;
          }
        }
        while (
          high < ast.comments.length &&
          (ast.comments[high].end || 0) < node.end
        ) {
          high++;
        }
        if (high > low) {
          ast.comments.splice(low, high - low);
        }
      }
    },

    lookup(node, name, stack) {
      return lookup(
        this,
        this.inType ? "type_decls" : "decls",
        node,
        name,
        stack
      );
    },

    lookupNonlocal(node, name, stack) {
      return lookup(this, "decls", node, name, stack, true);
    },

    lookupValue(node, name, stack) {
      return lookup(this, "decls", node, name, stack);
    },

    lookupType(node, name, stack) {
      return lookup(this, "type_decls", node, name, stack);
    },

    stackClone() {
      return this.stack.slice();
    },

    top() {
      return this.stack[this.stack.length - 1];
    },

    traverse(root) {
      return traverseAst(
        root,
        (node) => {
          try {
            if (this.shouldExclude && this.shouldExclude(node)) {
              // don't visit any children, but do call post
              return [];
            }
            const override = this.productInfo?.productOverrides.get(node);
            if (override != null) {
              this.top().productMask = override;
            }
            switch (node.type) {
              case "MemberExpression": {
                if (isLookupCandidate(node)) {
                  return (this.pre && this.pre(node)) ?? ["object"];
                }
                break;
              }
              case "UnaryExpression":
                if (node.operator === ":" && !this.inType) {
                  this.nextExposed[node.argument.name] = true;
                }
                break;
              case "AttributeList":
                return [];
              case "Program":
                initProgramNode(this, node);
                if (
                  this.rezAst !== node &&
                  !this.stack[0].sn.nodes?.has(node) &&
                  node.loc?.source !== "api.mir"
                ) {
                  this.stack[0].sn.nodes?.set(node, this.stackClone());
                }
                break;
              case "TypeSpecList":
              case "TypeSpecPart":
                this.inType++;
                break;
              case "ImportModule":
              case "Using": {
                handleImportUsing(this, node);
                break;
              }
              case "CatchClause":
                if (node.param) {
                  const { sn: parent, productMask } = this.top();
                  if (!parent.decls) parent.decls = {};
                  const id =
                    node.param.type === "Identifier"
                      ? node.param
                      : node.param.left;
                  this.stack.push({
                    sn: {
                      type: "BlockStatement",
                      fullName: parent.fullName,
                      name: undefined,
                      node: node.body,
                      decls: { [id.name]: [id] },
                      attributes: StateNodeAttributes.NONE,
                      productMask,
                    },
                    productMask,
                  });
                }
                break;
              case "ForStatement":
                if (node.init && node.init.type === "VariableDeclaration") {
                  const {
                    sn: { fullName },
                    productMask,
                  } = this.top();
                  this.stack.push({
                    sn: {
                      type: "BlockStatement",
                      fullName,
                      name: undefined,
                      node: node,
                      attributes: StateNodeAttributes.NONE,
                      productMask,
                    },
                    productMask,
                  });
                }
                break;
              case "BlockStatement": {
                const parent = this.top().sn;
                if (
                  parent.node === node ||
                  (parent.type !== "FunctionDeclaration" &&
                    parent.type !== "BlockStatement")
                ) {
                  break;
                }
                // fall through
              }
              case "ClassDeclaration":
              case "FunctionDeclaration":
              case "ModuleDeclaration": {
                const { sn: parent, productMask: parentMask } = this.top();
                const productMask =
                  node.type === "BlockStatement"
                    ? parentMask
                    : computeProductMask(node, this, parentMask);
                const name = "id" in node ? node.id && node.id.name : undefined;
                if (name && node.type === "ClassDeclaration") {
                  // nested class declarations are strage. They are looked up in
                  // their parent's context (obviously) but their lookup context
                  // jumps straight to the global scope. So when called from
                  // (for example) buildDataFlowGraph the stack will only
                  // contain the global scope, which won't reference the nested
                  // class. So we look it up in allDeclarations to be safe.
                  const sn = this.nestedClasses?.[name]?.find(
                    (d) => d.node === node
                  );
                  if (sn) {
                    this.stack.push({ sn, productMask });
                    break;
                  }
                }
                const fullName = this.stack
                  .map((e) => e.sn.name)
                  .concat(name)
                  .filter((e) => e != null)
                  .join(".");
                const elm = {
                  type: node.type,
                  name,
                  fullName,
                  node,
                  attributes:
                    node.type === "BlockStatement"
                      ? 0
                      : stateNodeAttrs(node.attrs),
                  productMask,
                } as StateNode;
                this.stack.push({ sn: elm, productMask });
                if (name) {
                  if (!parent.decls) parent.decls = {};
                  if (hasProperty(parent.decls, name)) {
                    if (node.type === "ModuleDeclaration") {
                      const e = parent.decls[name].find(
                        (d): d is ModuleStateNode =>
                          d.type === "ModuleDeclaration"
                      );
                      if (e != null) {
                        e.node = node;
                        if (
                          !e.nodes.has(node) &&
                          node.loc?.source &&
                          /\.mc$/.test(node.loc?.source)
                        ) {
                          e.nodes.set(node, this.stackClone().slice(0, -1));
                        }
                        if (productMask != null) {
                          e.productMask = (e.productMask ?? 0n) | productMask;
                        }
                        this.top().sn = e;
                        break;
                      }
                    }
                    const e = parent.decls[name].find(
                      (d: {
                        type: string;
                        node?: mctree.Node;
                      }): d is StateNode => d.node === elm.node
                    );
                    if (e != null) {
                      e.node = node;
                      this.top().sn = e;
                      break;
                    }
                  } else {
                    parent.decls[name] = [];
                  }
                  if (
                    node.type === "FunctionDeclaration" &&
                    node.params &&
                    node.params.length
                  ) {
                    const decls: StateNodeDecls = (elm.decls = {});
                    node.params.forEach(
                      (p) => (decls[variableDeclarationName(p)] = [p])
                    );
                  }
                  parent.decls[name].push(elm);
                  if (
                    node.type === "ModuleDeclaration" ||
                    node.type === "ClassDeclaration"
                  ) {
                    if (!parent.type_decls) parent.type_decls = {};
                    if (!hasProperty(parent.type_decls, name)) {
                      parent.type_decls[name] = [];
                    }
                    parent.type_decls[name].push(elm);
                    if (elm.type === "ModuleDeclaration") {
                      elm.nodes = new Map();
                      if (node.loc?.source !== "api.mir") {
                        elm.nodes.set(
                          node as mctree.ModuleDeclaration,
                          this.stackClone().slice(0, -1)
                        );
                      }
                    }
                  }
                  break;
                }
                break;
              }
              // an EnumDeclaration doesn't create a scope, but
              // it does create a type (if it has a name)
              case "EnumDeclaration":
                if (!node.id) {
                  enumFixup(this, node, null);
                  this.inType++;
                  break;
                }
              // fall through
              case "TypedefDeclaration": {
                this.inType++;
                const name = node.id!.name;
                const { sn: parent, productMask: parentMask } = this.top();
                if (!parent.type_decls) parent.type_decls = {};
                if (!hasProperty(parent.type_decls, name)) {
                  parent.type_decls[name] = [];
                } else if (
                  parent.type_decls[name].find(
                    (n) => (isStateNode(n) ? n.node : n) === node
                  )
                ) {
                  break;
                }
                const productMask = computeProductMask(node, this, parentMask);
                const decl = {
                  type: node.type,
                  node,
                  name,
                  fullName: parent.fullName + "." + name,
                  attributes: stateNodeAttrs(node.attrs),
                  stack: this.stackClone(),
                  productMask,
                } as TypedefStateNode | EnumStateNode;
                parent.type_decls[name].push(decl);
                if (node.type === "EnumDeclaration") {
                  enumFixup(this, node, decl as EnumStateNode);
                }
                this.allCached?.add(decl);
                break;
              }
              case "VariableDeclaration": {
                const { sn: parent, productMask: parentMask } = this.top();
                if (!parent.decls) parent.decls = {};
                const decls = parent.decls;
                const stack = this.stackClone();
                const productMask = computeProductMask(node, this, parentMask);
                node.declarations.forEach((decl) => {
                  const name = variableDeclarationName(decl.id);
                  let vsn: VariableStateNode | null | undefined;
                  if (!hasProperty(decls, name)) {
                    decls[name] = [];
                  } else {
                    vsn = decls[name].find(
                      (n: {
                        type: string;
                        node?: unknown;
                      }): n is VariableStateNode => n.node === decl
                    );
                  }
                  if (!vsn) {
                    decl.kind = node.kind;
                    vsn = {
                      type: "VariableDeclarator",
                      node: decl,
                      name,
                      fullName: parent.fullName + "." + name,
                      stack,
                      attributes: stateNodeAttrs(node.attrs),
                      productMask,
                    };
                    decls[name].push(vsn);
                    if (node.kind === "const") {
                      if (!hasProperty(this.index, name)) {
                        this.index[name] = [];
                      }
                      pushUnique(this.index[name], parent);
                      this.allCached?.add(vsn);
                    }
                  }
                  if (decl.init && productMask !== parentMask) {
                    this.stack.push({ sn: vsn, productMask });
                    this.traverse(decl.init);
                    this.stack.pop();
                  }
                });
                if (productMask !== parentMask) {
                  return [];
                }
                break;
              }
              case "EnumStringBody": {
                if (this.inType !== 1) {
                  throw new Error(
                    `Expected inType to be 1 at EnumStringBody. Got ${this.inType}.`
                  );
                }
                this.inType--;
                break;
              }
            }
            if (this.pre) return this.pre(node);
          } catch (e) {
            handleException(this, node, e);
          }
          return null;
        },
        (node) => {
          try {
            let ret;
            if (this.shouldExclude && this.shouldExclude(node)) {
              // delete the node.
              ret = false as const;
            } else {
              const type = node.type;
              if (this.post) ret = this.post(node);
              switch (type) {
                case "EnumDeclaration":
                case "TypeSpecPart":
                case "TypeSpecList":
                case "TypedefDeclaration":
                  this.inType--;
                  break;
                case "EnumStringBody":
                  this.inType++;
                  break;
              }
              const parent = this.top();
              if (
                parent.sn.node === node ||
                // The pre function might cause node.body to be skipped,
                // so we need to check here, just in case.
                // (this actually happens with prettier-extension-monkeyc's
                // findItemsByRange)
                (node.type === "CatchClause" && parent.sn.node === node.body)
              ) {
                let top = this.stack.pop()!;
                if (node.type === "Program") {
                  top = { ...top };
                  delete top.usings;
                  delete top.imports;
                  this.stack.push(top);
                }
              }
            }
            if (ret != null && node.loc && node.loc.source && this.fnMap) {
              const fnInfo = this.fnMap[node.loc.source];
              fnInfo && fnInfo.ast && this.removeNodeComments(node, fnInfo.ast);
            }
            return ret;
          } catch (e) {
            handleException(this, node, e);
          }
        }
      );
    },
  } as ProgramStateLive;
}

export async function collectNamespaces(
  ast: mctree.Program,
  stateIn?: ProgramState
): Promise<ProgramStateNode> {
  const state = (stateIn || {}) as ProgramStateLive;
  if (!state.nextExposed) state.nextExposed = {};
  if (!state.index) state.index = {};
  if (!state.stack) {
    state.stack = [
      {
        sn: {
          type: "Program",
          name: "$",
          fullName: "$",
          node: undefined,
          nodes: new Map(),
          attributes: StateNodeAttributes.NONE,
        },
      },
    ];
    state.stack[0].sn.stack = [state.stack[0]];
  }
  if (!state.lookupRules) {
    const rules = state?.config?.compilerLookupRules || "DEFAULT";
    if (rules !== "COMPILER1" && rules !== "COMPILER2") {
      const match = state.sdk?.match(/-(\d+\.\d+\.\d+).(compiler2beta)?/i);
      if (match && (match[2] || parseSdkVersion(match[1]) >= 4001006)) {
        state.lookupRules = "COMPILER2";
      } else {
        state.lookupRules = "COMPILER1";
      }
    }
  }

  if (!state.traverse) {
    state.diagnostics = {};
    state.inlineDiagnostics = {};
    Object.assign(state, stateFuncs());
  }

  state.inType = 0;

  state.traverse(ast);
  await logPromise;

  if (state.inType) {
    throw new Error(`inType was non-zero on exit: ${state.inType}`);
  }
  if (state.stack.length !== 1) {
    throw new Error("Invalid AST!");
  }
  if (state.stack[0].sn.type !== "Program") {
    throw new Error("Bottom of stack was not a Program!");
  }
  return state.stack[0].sn;
}

export function formatAst(
  node: mctree.Node,
  monkeyCSource: string | null = null,
  options: Record<string, unknown> | null = null
) {
  /*
   * The estree printer sometimes looks at the parent node without
   * checking that there *is* a parent node (eg it assumes all
   * BinaryExpressions have a parent node, and crashes if they don't).
   * To avoid issues, wrap nodes in an ParenthesizedExpression.
   * The printer knows that parentless ParenthesizedExpressions
   * should be ignored.
   */
  switch (node.type) {
    case "BlockStatement":
      if (node.body.length) break;
      return Promise.resolve("{}");
    case "Program":
    case "ExpressionStatement":
      break;
    default: {
      const e: mctree.ParenthesizedExpression = {
        type: "ParenthesizedExpression",
        expression: node as mctree.ExpressionStatement["expression"],
      };
      node = e;
    }
  }
  // If we *do* have the original source, pass that in ahead of the
  // json. The parser knows to just treat the last line of the input
  // as the ast itself, and the printers will find what they're
  // looking for in the source.
  const source = (monkeyCSource || "") + "\n" + serializeMonkeyC(node);
  return Promise.resolve(
    Prettier.format(source, {
      ...(options || {}),
      parser: "monkeyc-json",
      plugins: [MonkeyC],
      pluginSearchDirs: false,
      endOfLine: "lf",
    })
  );
}

function findNamesInExactScope(decl: StateNode, regexp: RegExp) {
  if (!decl.decls) return [];
  return Object.entries(decl.decls).flatMap(([name, decls]) =>
    regexp.test(name) ? { name, decls } : []
  );
}

export function findNamesInScope(
  declStack: StateNode[][],
  pattern: string | RegExp
) {
  const regex =
    typeof pattern === "string"
      ? new RegExp(pattern.replace(/\W/g, "").split("").join(".*"), "i")
      : pattern;
  const results = new Map<
    string,
    Map<number, Array<{ decl: StateNodeDecl; parent: StateNode }>>
  >();
  const helper = (decls: StateNode[], depth: number) => {
    decls.forEach((parent) => {
      if (parent.type === "ClassDeclaration") {
        if (parent.superClass && parent.superClass !== true) {
          helper(parent.superClass, depth);
        }
      }
      findNamesInExactScope(parent, regex).forEach(({ name, decls }) => {
        let names = results.get(name);
        if (!names) {
          results.set(name, (names = new Map()));
        }
        names.set(
          depth,
          decls.map((decl) => ({ decl, parent }))
        );
      });
    });
  };
  let depth = 0;
  while (depth < declStack.length) {
    helper(declStack[declStack.length - 1 - depth], depth);
    depth++;
  }
  return Array.from(results.values())
    .map((m) =>
      Array.from(m).map(([depth, entries]) =>
        entries.map(({ decl, parent }) => [decl, { parent, depth }] as const)
      )
    )
    .flat(2);
}

export function mapVarDeclsByType(
  state: ProgramStateAnalysis,
  decls: StateNodeDecl[],
  node: mctree.Node,
  typeMap: TypeMap | null | undefined
) {
  return decls.flatMap((decl): StateNodeDecl | StateNodeDecl[] => {
    if (
      decl.type === "VariableDeclarator" ||
      decl.type === "Identifier" ||
      decl.type === "BinaryExpression"
    ) {
      const type = typeMap?.get(node);
      return type ? getStateNodeDeclsFromType(state, type) : [];
    }
    return decl;
  });
}

export function formatScopedName(
  node: mctree.ScopedName | mctree.ThisExpression
): string {
  if (node.type === "ThisExpression") return node.text;
  if (node.type === "Identifier") return node.name;
  return `${formatScopedName(node.object)}.${node.property.name}`;
}

export function formatAstWithFilter(node: mctree.Node, doFilter: boolean) {
  if (doFilter) {
    const filter = (s: mctree.Node) =>
      s.type !== "ClassDeclaration" &&
      s.type !== "ModuleDeclaration" &&
      s.type !== "FunctionDeclaration";
    switch (node.type) {
      case "ClassDeclaration":
        if (node.body?.body) {
          node = { ...node };
          node.body = { ...node.body };
          node.body.body = node.body.body.filter((c) => filter(c.item));
        }
        break;
      case "ModuleDeclaration":
        if (node.body?.body) {
          node = { ...node };
          node.body = { ...node.body };
          node.body.body = node.body.body.filter(filter);
        }
        break;
      case "Program":
        if (node.body) {
          node = { ...node };
          node.body = node.body.filter(filter);
        }
        break;
    }
  }
  return formatAst(node, null, { printWidth: 10000 });
}

export function formatAstLongLines(node: mctree.Node) {
  return formatAstWithFilter(node, true);
}

export async function createDocumentationMap(
  functionDocumentation: { name: string; parent: string; doc: string }[]
) {
  const docMap = new Map<string, string>();
  const state = await analyze({}, {}, undefined, {});
  functionDocumentation.forEach((info) => {
    state.allFunctions[info.name]?.forEach(
      (decl) =>
        decl.node?.loc?.source === "api.mir" &&
        decl.fullName.endsWith(`.${info.parent}.${info.name}`) &&
        docMap.set(
          decl.fullName,
          info.doc
            .replace(
              /@example\s*(.*?)<br\/>(.*?)(@|<div class|$)/g,
              (match, title, m1, m2) =>
                `\n#### Example: ${title}\n\`\`\`${m1.replace(
                  /<br\/>/g,
                  "\n"
                )}\`\`\`${m2}`
            )
            .replace(/(\*.*?)\s*<br\/>\s*(?!\s*\*)/g, "$1\n\n")
            .replace(/@note/g, "\n#### Note\n")
            .replace(/@see/, "\n#### See Also:\n$&")
            .replace(/@see\s+(.*?)(?=<br\/>)/g, "\n  * {$1}")
            .replace(/@throws/, "\n#### Throws:\n$&")
            .replace(/@throws\s+(.*?)(?=<br\/>)/g, "\n  * $1")
            .replace(/@option\s+\w+\s+(.*?)(?=<br\/>)/g, "\n  - $1")
            .replace(
              /@since\s+(.*?)(?=<br\/>)/,
              "\n#### Since:\nAPI Level $1\n"
            )
            .replace(/<div class="description">/, "### Description\n")
            .replace(/<div class="param">/, "\n#### Parameters\n$&")
            .replace(/<div class="param">/g, "  \n*")
            .replace(/\s*<div[^>]*>/g, "  \n\n")
            .replace(/\s*<br\/>\s*([@*])/g, "\n$1")
            //.replace(/\s\s\s(\s)*(?!\/\/)/g, "  \n")
            .replace(/<[^>]*>/g, "")
            .replace(/@/g, "  \n\n@")
            //.replace(/\s\*/g, "  \n*")
            .replace(/\+(\w+)\+/g, "`$1`")
            .trim()
            .replace(
              /\[((\s*(\w+::)+\w+\s*,)*(\s*(\w+::)+\w+\s*))\]/g,
              (arg, a1: string) => {
                return a1
                  .split(",")
                  .map((s) => {
                    const name = s.trim().replace(/::/g, ".");
                    const decl = lookupByFullName(state, name);
                    if (decl && decl.length === 1) {
                      const sn: StateNodeDecl & { name?: string } = decl[0];
                      const link = makeToyboxLink(sn);
                      return `[${sn.name || name}](${link})`;
                    }
                    return s;
                  })
                  .join(" or ");
              }
            )
            .replace(
              /\{(\s*(?:\w+::)+\w+(?:#\w+)?|https:\/\/\S+)\s*(\S.*?)?\s*\}/g,
              (arg, a1: string, a2: string) => {
                if (a1.startsWith("https://")) {
                  return `[${a2 || a1}](${a1})`;
                }
                let name = a1.trim().replace(/::|#/g, ".");
                if (!name.startsWith("Toybox")) {
                  name = `Toybox.${name}`;
                }
                const decl = lookupByFullName(state, name);
                if (decl && decl.length === 1) {
                  const link = makeToyboxLink(decl[0]);
                  return `[${a2 || a1}](${link})`;
                }
                return arg;
              }
            )
        )
    );
  });
  return docMap;
}

export function makeToyboxLink(result: StateNodeDecl, root?: string) {
  const make_link = (fullName: string, fragment?: string) => {
    const path = fullName.split(".");
    return (
      `${root ?? "https://developer.garmin.com/connect-iq/api-docs/"}${path
        .slice(1, fragment ? -1 : undefined)
        .join("/")}.html` +
      (fragment ? `#${path.slice(-1)[0]}-${fragment}` : "")
    );
  };
  switch (result.type) {
    case "ClassDeclaration":
    case "ModuleDeclaration":
      if (result.fullName === "$.Toybox") {
        return make_link("$.index");
      }
      if (result.fullName.startsWith("$.Toybox")) {
        return make_link(result.fullName);
      }
      break;

    case "FunctionDeclaration":
      return make_link(result.fullName, "instance_function");

    case "EnumStringMember":
      if (result.init.enumType && typeof result.init.enumType === "string") {
        return make_link("$." + result.init.enumType, "module");
      }
      break;

    case "EnumDeclaration":
      return make_link(result.fullName, "module");

    case "TypedefDeclaration":
      return make_link(result.fullName, "named_type");

    case "VariableDeclarator":
      return make_link(result.fullName, "var");
  }
  return null;
}

export function lookupByFullName(state: ProgramState, fullName: string) {
  const sn = state.stack?.[0].sn;
  return sn
    ? fullName.split(".").reduce(
        (results: StateNodeDecl[], part) => {
          return results
            .flatMap((result) =>
              isStateNode(result)
                ? result.decls?.[part] || result.type_decls?.[part]
                : null
            )
            .filter((sn): sn is StateNodeDecl => !!sn);
        },
        [sn]
      )
    : [];
}

function handleException(
  state: ProgramStateLive,
  node: mctree.Node,
  exception: unknown
): never {
  try {
    const fullName = state.stack
      .map((e) => e.sn.name)
      .concat(
        "name" in node && typeof node.name === "string" ? node.name : undefined
      )
      .filter((e) => e != null)
      .join(".");
    const location =
      node.loc && node.loc.source
        ? `${node.loc.source}:${node.loc.start.line || 0}:${
            node.loc.end.line || 0
          }`
        : "<unknown>";
    const message = `Got exception \`${
      exception instanceof Error
        ? exception.message
        : Object.prototype.toString.call(exception)
    }' while processing node ${fullName}:${node.type} from ${location}`;
    if (exception instanceof Error) {
      exception.message = message;
    } else {
      exception = new Error(message);
    }
  } catch {
    throw exception;
  }
  throw exception;
}

function findUsing(
  state: ProgramStateLive,
  stack: ProgramStateStack,
  using: ImportUsing
) {
  if (using.module) return using.module;
  let module = stack[0].sn;
  const find = (node: mctree.ScopedName) => {
    let name;
    if (node.type === "Identifier") {
      name = node.name;
    } else {
      find(node.object);
      name = node.property.name;
    }
    if (hasProperty(module.decls, name)) {
      const decls = module.decls[name];
      if (
        decls &&
        decls.length === 1 &&
        decls[0].type === "ModuleDeclaration"
      ) {
        module = decls[0];
        return true;
      }
    }
    return false;
  };
  if (find(using.node.id)) {
    using.module = module as ModuleStateNode;
    return using.module;
  }

  if (state.config?.checkInvalidSymbols !== "OFF") {
    diagnostic(
      state,
      using.node.id,
      formatAstLongLines(using.node.id).then(
        (nodeStr) => `Unable to resolve import of ${nodeStr}`
      ),
      state.config?.checkInvalidSymbols || "WARNING"
    );
  }
  return null;
}

export function findUsingForNode(
  state: ProgramStateLive,
  stack: ProgramStateStack,
  i: number,
  node: mctree.Identifier
) {
  let imports = null;
  while (i >= 0) {
    const si = stack[i--];
    if (hasProperty(si.usings, node.name)) {
      const using = si.usings[node.name];
      return findUsing(state, stack, using);
    }
    if (si.imports) {
      for (let j = si.imports.length; j--;) {
        const using = si.imports[j];
        const module = findUsing(state, stack, using);

        if (module) {
          if (hasProperty(module.type_decls, node.name)) {
            const mask = stack.at(-1)?.productMask;
            const item = module.type_decls[node.name].filter(
              (d) =>
                mask == null || filteredStateNodeDeclMask(state, d, mask) !== 0n
            );
            if (item.length === 0) {
              continue;
            }
            if (!imports) imports = [];
            imports.push({
              name: `${module.fullName}.${node.name}`,
              decls: { parent: si.sn, results: item },
            });
          }
        }
      }
    }
  }
  return imports;
}

export function getApiFunctionInfo(
  state: ProgramState,
  func: FunctionStateNode
): FunctionInfo | false {
  const processInterfaces = (tsp: mctree.SingleTypeSpec) => {
    if (tsp.type !== "TypeSpecPart" || tsp.callspec || tsp.generics) {
      return;
    }
    if (tsp.body?.body) {
      const intf = tsp.body.body as unknown as mctree.ClassElement[];
      if (intf.some((item) => item.item.type === "FunctionDeclaration")) {
        if (!state.calledInterfaces) {
          state.calledInterfaces = new Map();
        }
        const elems = state.calledInterfaces.get(func);
        if (!elems) {
          state.calledInterfaces.set(func, [intf]);
        } else {
          pushUnique(elems, intf);
        }
      }
      return;
    }
    if (typeof tsp.name !== "string" && state.lookupType) {
      const [, results] = state.lookupType(tsp.name);
      if (!results) return;
      results.forEach((result) =>
        result.results.forEach((sn) => {
          if (sn.type === "TypedefDeclaration") {
            sn.node.ts.argument.ts.forEach(processInterfaces);
          }
        })
      );
    }
  };
  func.node.params?.forEach(
    (param) =>
      param.type === "BinaryExpression" &&
      param.right.ts.forEach(processInterfaces)
  );
  if (
    func.fullName === "$.Toybox.Lang.Method.invoke" ||
    (func.node.params &&
      func.node.params.some(
        (param) =>
          param.type === "BinaryExpression" &&
          param.right.ts.some(
            (tsp) => tsp.type === "TypeSpecPart" && tsp.callspec
          )
      ))
  ) {
    if (!state.invokeInfo) {
      state.invokeInfo = {
        modifiedDecls: new Set(),
        calledFuncs: new Set(),
        callsExposed: true,
      };
    }
    if (func.name === "initialize") {
      const top = func.stack![func.stack!.length - 1].sn;
      if (top.type === "ClassDeclaration") {
        top.hasInvoke = true;
      }
    }
    return state.invokeInfo;
  }
  return false;
}

export function markInvokeClassMethod(
  state: ProgramStateAnalysis,
  func: FunctionStateNode
) {
  func.info = state.invokeInfo;
}

export function isLocal(v: VariableStateNode) {
  return v.stack[v.stack.length - 1]?.sn.type === "BlockStatement";
}

export function isClassVariable(v: VariableStateNode) {
  return v.stack[v.stack.length - 1]?.sn.type === "ClassDeclaration";
}

export function resolveDiagnostics(diagnostics?: PreDiagnostic[]) {
  return diagnostics
    ? Promise.all(
        diagnostics
          ?.filter((diagnostic) => typeof diagnostic.message !== "string")
          .map((diagnostic) => diagnostic.message)
      ).then(() => {
        const groups: Map<string, Diagnostic[]> = new Map();
        diagnostics.forEach((d) => {
          let key = `${d.loc.start.offset}:${d.loc.end.offset}`;
          if (d.related) {
            key +=
              ":" +
              d.related
                .map((r) => `${r.loc.start.offset}:${r.loc.end.offset}`)
                .join(":");
          }
          if (!d.message) {
            groups.delete(key);
          } else {
            const group = groups.get(key);
            if (!group) {
              groups.set(key, [d as Diagnostic]);
            } else {
              const index = group.findIndex((g) => g.message === d.message);
              if (index < 0) {
                group.push(d as Diagnostic);
              } else {
                group[index] = d as Diagnostic;
              }
            }
          }
        });
        diagnostics.splice(0);
        diagnostics.push(...Array.from(groups.values()).flat());
        return diagnostics as Diagnostic[];
      })
    : diagnostics;
}

export function resolveDiagnosticsMap(
  diagnosticsMap: Record<string, PreDiagnostic[]>
) {
  return Promise.all(
    Object.values(diagnosticsMap).map((diagnostics) =>
      resolveDiagnostics(diagnostics)
    )
  ).then(() => diagnosticsMap as Record<string, Diagnostic[]>);
}

export function clearDiagnosticsMap(
  diagnosticsMap: Record<string, PreDiagnostic[]> | undefined,
  node: mctree.Node
) {
  const loc = node.loc;
  if (!loc?.source) return;
  const diagnostics = diagnosticsMap?.[loc.source];
  if (!diagnostics) return;
  for (let i = diagnostics.length; i--;) {
    const diagnostic = diagnostics[i];
    if (
      diagnostic.loc.start.offset >= loc.start.offset &&
      diagnostic.loc.end.offset <= loc.end.offset
    ) {
      diagnostics.splice(i, 1);
    }
  }
}

export function clearDiagnostics(state: ProgramState, node: mctree.Node) {
  clearDiagnosticsMap(state.diagnostics, node);
  clearDiagnosticsMap(state.inlineDiagnostics, node);
}

export function mergeDiagnostics(
  state: ProgramState,
  diags: typeof state.diagnostics
) {
  if (diags) {
    if (!state.diagnostics) {
      state.diagnostics = diags;
    } else {
      Object.entries(diags).forEach(([key, diags]) => {
        if (!hasProperty(state.diagnostics, key)) {
          state.diagnostics![key] = diags;
        } else {
          state.diagnostics[key].push(...diags);
        }
      });
    }
  }
}

export function diagnostic(
  state: ProgramState,
  node: mctree.Node,
  message: string | Promise<string> | null,
  type: DiagnosticType = "INFO",
  extra?: Diagnostic["extra"]
) {
  if (!state.diagnostics) state.diagnostics = {};
  diagnosticHelper(state.diagnostics, node, message, type, extra);
}

export function diagnosticHelper(
  diagnostics: Record<string, PreDiagnostic[]>,
  node: mctree.Node,
  message: string | Promise<string> | null,
  type: DiagnosticType = "INFO",
  extra: Diagnostic["extra"] | undefined
) {
  const loc = node.loc;
  if (!loc || !loc.source || loc.source === "api.mir") return;
  const source = loc.source;
  if (!hasProperty(diagnostics, source)) {
    if (!message) return;
    diagnostics[source] = [];
  }
  const diags = diagnostics[source];
  const diag: PreDiagnostic = {
    type,
    loc,
    message:
      message == null
        ? null
        : typeof message === "string"
          ? message
          : message.then((m) => (diag.message = m)),
  };
  if (extra) {
    diag.extra = extra;
  }
  if (node.origins) {
    diag.related = [];
    const related = diag.related;
    node.origins.forEach((origin) => {
      if (origin.loc.source) {
        related.push({
          loc: origin.loc as DiagnosticInfo["loc"],
          message: `inlined from ${origin.func}`,
        });
      }
    });
  }
  diags.push(diag);
}

export function getSuperClasses(klass: ClassStateNode) {
  if (klass.superClasses) return klass.superClasses;
  if (!klass.superClass || klass.superClass === true) return null;
  const superClasses = (klass.superClasses = new Set());
  klass.superClass.forEach((s) => {
    superClasses.add(s);
    const rest = getSuperClasses(s);
    if (rest) {
      rest.forEach((r) => superClasses.add(r));
    }
  });
  return superClasses;
}
