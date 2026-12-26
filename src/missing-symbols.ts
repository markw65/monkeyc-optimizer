import { mctree } from "@markw65/prettier-plugin-monkeyc";
import { diagnostic, formatAstLongLines } from "./api";
import { categorizeLookupResults, SymbolStatus } from "./api-utils";
import { BuildConfig, DiagnosticType } from "./build-config";
import { unhandledType } from "./data-flow";
import { TypeMap } from "./optimizer";
import {
  LookupDefinition,
  ProductInfo,
  ProgramStateAnalysis,
  StateNodeAttributes,
} from "./optimizer-types";
import { getProductListForMask } from "./product-helpers";
import { visitReferences } from "./visitor";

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
            const { status, definitelyMissingMask, maybeMissingMask } =
              categorizeLookupResults(productMask, results);
            switch (status) {
              case SymbolStatus.Good:
                return undefined;
              case SymbolStatus.MaybeUndefinedForSomeProducts:
                diagnostic(
                  state,
                  node,
                  getMissingSymbolName(node, results).then((nodeStr) =>
                    maybeMissingSymbolMessage(
                      `'${nodeStr}' may be undefined`,
                      state.productInfo!,
                      productMask,
                      maybeMissingMask!
                    )
                  ),
                  diagnosticType
                );
                return undefined;
              case SymbolStatus.IsUndefinedForSomeProducts:
                diagnostic(
                  state,
                  node,
                  getMissingSymbolName(node, results).then((nodeStr) =>
                    maybeMissingSymbolMessage(
                      `'${nodeStr}' is undefined`,
                      state.productInfo!,
                      productMask,
                      definitelyMissingMask!
                    )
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
        (node) => {
          if (state.top().productMask !== 0n) {
            return true;
          }
          diagnostic(
            state,
            node,
            "This code is not included in any build",
            "UNNECESSARY"
          );
          return false;
        },
        typeMap
      );

    for (const v of Object.values(state.fnMap)) {
      v.ast && (await report(v.ast));
    }
    state.rezAst && (await report(state.rezAst));
  }
}

function maybeMissingSymbolMessage(
  message: string,
  productInfo: ProductInfo,
  contextMask: bigint,
  mask: bigint
) {
  if (mask === contextMask) {
    return message;
  }
  const list = getProductListForMask(productInfo, mask);
  const devices =
    list.length < 6
      ? ` for ${list.length > 1 ? list.slice(0, -1).join(", ") + ", and " + list.at(-1) : list[0]}`
      : ` for some devices, including ${list.slice(0, 2).join(", ")} and ${list.length - 2} others`;
  return message + devices;
}

async function getMissingSymbolName(
  node: mctree.Node,
  results: LookupDefinition[]
) {
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "MemberExpression": {
      if (node.computed) break;
      if (node.object.type === "Identifier") break;
      const parents = results
        .map((r) => r.parent?.fullName)
        .filter((p, i, arr) => p !== arr[i - 1]);
      if (parents.length === 1 && parents[0]) {
        return `${parents[0]}.${node.property.name}`;
      }
      break;
    }
  }
  return formatAstLongLines(node);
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
