import { mctree } from "@markw65/prettier-plugin-monkeyc";
import { expect } from "chai";
import { lookupWithType } from "../../src/api";
import { TypeMap } from "../../src/optimizer";
import {
  LookupDefinition,
  ProgramStateAnalysis,
} from "../../src/optimizer-types";
import {
  assertArray,
  create_product_program_analysis,
  find_by_name,
} from "./test-utils";

function memberName(node: mctree.Node): string {
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "ThisExpression":
      return "self";
    case "MemberExpression":
      if (!node.computed && node.property.type === "Identifier") {
        return `${memberName(node.object)}.${node.property.name}`;
      }
      break;
  }
  throw new Error(`Unsupported expression in test key: ${node.type}`);
}

function collectLookupResults(
  state: ProgramStateAnalysis,
  typeMap: TypeMap | undefined | null,
  targetFuncName: string
) {
  const found = new Map<string, LookupDefinition[] | null | false>();
  const enum TargetState {
    Before,
    In,
    After,
  }
  let targetState = TargetState.Before;

  const prevPre = state.pre;
  const prevPost = state.post;

  state.pre = (node) => {
    if (targetState === TargetState.After) {
      return [];
    }
    if (node.type === "FunctionDeclaration") {
      if (node.id?.name === targetFuncName) {
        targetState = TargetState.In;
        return null;
      }
      return [];
    }
    if (targetState === TargetState.In) {
      if (node.type === "Identifier" && node.name === "K") {
        const [, res] = state.lookup(node, null);
        found.set("Identifier:K", res);
      } else if (
        node.type === "MemberExpression" &&
        !node.computed &&
        node.property.type === "Identifier" &&
        node.property.name === "K"
      ) {
        const key = `${memberName(node.object)}.K`;
        const [, res] =
          node.object.type === "Identifier" && node.object.name === "x"
            ? lookupWithType(state, node, typeMap)
            : state.lookup(node, null);
        found.set(key, res);
      }
    }
    return null;
  };

  state.post = (node) => {
    if (
      node.type === "FunctionDeclaration" &&
      node.id?.name === targetFuncName
    ) {
      targetState = TargetState.After;
    }
    return null;
  };

  try {
    Object.values(state.fnMap).forEach((f) => {
      if (f.parserError) throw f.parserError;
      if (!f.ast) throw new Error(`Missing ast for '${f.name}'`);
      state.traverse(f.ast);
    });
  } finally {
    state.pre = prevPre;
    state.post = prevPost;
  }

  return found;
}

export function lookupExlusionTests() {
  describe("Product-masked lookup resolution", () => {
    it("resolves partial overrides across diamond DAG and deduplicates module fallbacks", async () => {
      const source = `
      // @product fr235 not235
      // @product fr245 not245
      // @product fr255 not255

      (:not235 :not255)
      const K = "$.K";

      module MD {
        const K = "md";
        class D {}
      }

      (:not245)
      module MB {
        const K = "$.MB1.K";
        class B extends MD.D {}
      }

      (:not235 :not255)
      module MB {
        const K = "$.MB2.K";
        class B extends MD.D {
          const K = "$.MB2.B.K";
        }
      }

      module MC {
        class C extends MB.B {
          function testAllPaths() as Void {
            var x = new C();
            var a = K;
            var b = C.K;
            var c = x.K;
          }

          (:not245 :not255)
          function testOnly235() as Void {
            var x = new C();
            var a = K;
            var b = C.K;
            var c = x.K;
          }

          (:not235 :not255)
          function testOnly245() as Void {
            var x = new C();
            var a = K;
            var b = C.K;
            var c = x.K;
          }
        }
      }
    `;

      // Adjust destructuring to match getFnMapAnalysis's exact return shape
      const { state, typeMap } = await create_product_program_analysis(
        source,
        "test.mc"
      );

      const expectedAll = new Set(["$.MB2.B.K", "$.MB1.K"]);
      const expected235 = new Set(["$.MB1.K"]);

      const getStringResults = (
        results: Map<string, false | LookupDefinition[] | null>,
        key: string
      ) => {
        const defs = results.get(key);
        assertArray(defs, key);
        return defs.flatMap((d) =>
          d.results.map(
            (r) =>
              r.type === "VariableDeclarator" &&
              r.node.init?.type === "Literal" &&
              r.node.init.value
          )
        );
      };

      // 1. All products active: fr245 resolves in MB2.B.K; fr235 & fr255 fall back to MB1.K (shadowing MD.K & Global K)
      const allResults = collectLookupResults(state, typeMap, "testAllPaths");
      for (const key of ["Identifier:K", "C.K", "x.K"]) {
        const decls = getStringResults(allResults, key);
        expect(decls.length, `${key} count`).to.equal(expectedAll.size);
        expect(new Set(decls), `${key} members`).to.deep.equal(expectedAll);
      }

      // 2. Restricted to fr235: only MB1.K is found
      const only235Results = collectLookupResults(
        state,
        typeMap,
        "testOnly235"
      );
      for (const key of ["Identifier:K", "C.K", "x.K"]) {
        const decls = getStringResults(only235Results, key);
        expect(new Set(decls), `${key} members`).to.deep.equal(expected235);
      }
    });

    it("walks enclosing module chain for ModuleDeclaration lookups and isolates nested classes", async () => {
      const source = `
      // @product fr235 not235
      // @product fr245 not245

      const K = "global";

      module Outer {
        (:not235)
        const K = "outer_245";

        module Inner {
          (:not245)
          const K = "inner_235";
        }

        class Container {
          class Nested {
            function testNested() as Void {
              var a = K;
              var b = Outer.Inner.K;
            }
          }
        }
      }
    `;

      const { state, typeMap } = await create_product_program_analysis(
        source,
        "nested.mc"
      );

      const results = collectLookupResults(state, typeMap, "testNested");

      // Nested class resolves at Global scope (must NOT see Outer.K)
      const nestedIdDeclsRaw = results.get("Identifier:K");
      assertArray(nestedIdDeclsRaw, "Identifier:K");

      const nestedIdDecls = nestedIdDeclsRaw.flatMap((d) => d.results);
      expect(new Set(nestedIdDecls)).to.deep.equal(
        new Set(find_by_name(state, "K"))
      );

      // Outer.Inner.K resolves Inner.K (fr235) + Outer.K (fr245)
      const modMemberDeclsRaw = results.get("Outer.Inner.K");
      assertArray(modMemberDeclsRaw, "Outer.Inner.K");
      const modMemberDecls = modMemberDeclsRaw.flatMap((d) => d.results);
      expect(new Set(modMemberDecls)).to.deep.equal(
        new Set([
          ...find_by_name(state, "Outer.Inner.K"),
          ...find_by_name(state, "Outer.K"),
        ])
      );
    });
  });
}
