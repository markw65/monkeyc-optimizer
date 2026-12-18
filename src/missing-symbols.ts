import { mctree } from "@markw65/prettier-plugin-monkeyc";
import { diagnostic, formatAstLongLines } from "./api";
import { BuildConfig, DiagnosticType } from "./build-config";
import {
  LookupDefinition,
  ProgramStateAnalysis,
  StateNodeAttributes,
} from "./optimizer-types";
import { visitReferences } from "./visitor";
import { TypeMap } from "./optimizer";
import { unhandledType } from "./data-flow";

export async function reportMissingSymbols(
  state: ProgramStateAnalysis,
  config?: BuildConfig,
  typeMap?: TypeMap | null
) {
  const diagnosticType =
    config?.checkInvalidSymbols !== "OFF"
      ? config?.checkInvalidSymbols || "WARNING"
      : null;
  const compiler2DiagnosticType =
    config?.checkCompilerLookupRules !== "OFF"
      ? config?.checkCompilerLookupRules || "WARNING"
      : null;
  if (
    diagnosticType &&
    !config?.compilerOptions?.includes("--Eno-invalid-symbol")
  ) {
    const checkTypes = config?.checkTypes?.toLowerCase() !== "off";
    const report = (ast: mctree.Program) =>
      visitReferences(
        state,
        ast,
        null,
        false,
        (node, results, error) => {
          const productMask = state.top().productMask;
          if (productMask === 0n) {
            // This function isn't included in any build, so ignore any errors
            return undefined;
          }
          if (node.type === "BinaryExpression" && node.operator === "has") {
            // Its not an error to check whether a property exists...
            return undefined;
          }
          if (!error) {
            handle_4_6_1_bug(state, compiler2DiagnosticType, node, results);
            if (productMask == null) return undefined;
            const status = handle_partial_definitions(productMask, results);
            switch (status) {
              case SymbolStatus.Good:
                return undefined;
              case SymbolStatus.MaybeUndefinedForSomeProducts:
                diagnostic(
                  state,
                  node,
                  formatAstLongLines(node).then(
                    (nodeStr) =>
                      `Symbol ${nodeStr} may be undefined for some devices`
                  ),
                  diagnosticType
                );
                return undefined;
              case SymbolStatus.IsUDefinedForSomeProducts:
                diagnostic(
                  state,
                  node,
                  formatAstLongLines(node).then(
                    (nodeStr) =>
                      `Symbol ${nodeStr} is undefined for some devices`
                  ),
                  diagnosticType
                );
                return undefined;
              case SymbolStatus.IsUndefinedForAllProducts:
                break;
              default:
                unhandledType(status);
            }
          }
          if (state.inType) {
            if (
              !checkTypes ||
              (node.type === "Identifier" && node.name.match(/^Void|Null$/))
            ) {
              return undefined;
            }
          }
          diagnostic(
            state,
            node,
            formatAstLongLines(node).then(
              (nodeStr) => `Undefined symbol ${nodeStr}`
            ),
            diagnosticType
          );
          return false;
        },
        undefined,
        undefined,
        typeMap
      );

    for (const v of Object.values(state.fnMap)) {
      v.ast && (await report(v.ast));
    }
    state.rezAst && (await report(state.rezAst));
  }
}

const enum SymbolStatus {
  Good,
  MaybeUndefinedForSomeProducts,
  IsUDefinedForSomeProducts,
  IsUndefinedForAllProducts,
}

function handle_partial_definitions(
  productMask: bigint,
  results: LookupDefinition[]
): SymbolStatus {
  let definitelyMissingMask = productMask;
  let maybeMissingMask = 0n;
  for (const ld of results) {
    const dm = ld.definitelyMissingMask;
    const mm = ld.maybeMissingMask;
    if (dm != null) {
      definitelyMissingMask &= dm;
    }
    if (mm != null) {
      maybeMissingMask |= mm;
    }
  }
  if (maybeMissingMask === 0n) {
    return SymbolStatus.Good;
  }
  if (definitelyMissingMask === 0n) {
    return SymbolStatus.MaybeUndefinedForSomeProducts;
  }
  return definitelyMissingMask !== productMask
    ? SymbolStatus.IsUDefinedForSomeProducts
    : SymbolStatus.IsUndefinedForAllProducts;
}

function handle_4_6_1_bug(
  state: ProgramStateAnalysis,
  compiler2DiagnosticType: DiagnosticType | null,
  node: mctree.Node,
  results: LookupDefinition[]
) {
  if (
    state.sdkVersion === 4001006 &&
    compiler2DiagnosticType &&
    node.type === "MemberExpression" &&
    (node.object.type === "Identifier" ||
      node.object.type === "MemberExpression") &&
    results.some((result) => {
      const parent = result.parent;
      if (!parent || parent.type !== "ClassDeclaration") {
        return false;
      }
      return result.results.some((sn) => {
        switch (sn.type) {
          case "VariableDeclarator":
          case "FunctionDeclaration":
            return (
              sn.attributes &
              (StateNodeAttributes.PRIVATE | StateNodeAttributes.PROTECTED)
            );
        }
        return false;
      });
    })
  ) {
    diagnostic(
      state,
      node,
      formatAstLongLines(node).then(
        (nodeStr) =>
          `The expression ${nodeStr} will fail at runtime using sdk-4.1.6`
      ),
      compiler2DiagnosticType
    );
    return true;
  }
  return false;
}
