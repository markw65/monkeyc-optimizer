import { assert } from "chai";
import { isStateNode } from "../../src/api";
import { hasProperty } from "../../src/ast";
import { analyze, getFileASTs } from "../../src/mc-rewrite";
import {
  BuildConfig,
  FilesToOptimizeMap,
  ProgramStateAnalysis,
  StateNodeDecl,
} from "../../src/optimizer-types";
import {
  ExactOrUnion,
  typeFromTypeStateNode,
  TypeTag,
} from "../../src/type-flow/types";
import { unionInto } from "../../src/type-flow/union-type";
import { generateDebugProductinfo, getFnMapAnalysis } from "../../src/analysis";
import { parseXml } from "../../src/xml-util";

export function create_program_analysis(
  source: string,
  filename: string,
  config: BuildConfig
) {
  const fnMap: FilesToOptimizeMap = {
    [filename]: {
      name: filename,
      monkeyCSource: source,
      output: "",
      excludeAnnotations: {},
      barrel: "",
    },
  };
  return getFileASTs(fnMap).then(() =>
    analyze(fnMap, {}, undefined, config || {})
  );
}

export async function create_product_program_analysis(
  source: string,
  filename: string,
  config: BuildConfig = { trustDeclaredTypes: true, propagateTypes: true }
) {
  const fnMap: FilesToOptimizeMap = {
    [filename]: {
      name: filename,
      monkeyCSource: source,
      output: "",
      excludeAnnotations: {},
      barrel: "",
    },
  };
  await getFileASTs(fnMap);
  const productInfo = await generateDebugProductinfo(fnMap);
  const manifestXML = parseXml(
    '<?xml version="1.0"?><iq:manifest version="3" xmlns:iq="http://www.garmin.com/xml/connectiq"/>'
  );
  return getFnMapAnalysis(fnMap, {}, manifestXML, config, productInfo);
}

export function find_by_name(state: ProgramStateAnalysis, name: string) {
  return name.split(".").reduce<StateNodeDecl[]>(
    (cur, next) => {
      return cur.flatMap((sn) =>
        isStateNode(sn)
          ? ((hasProperty(sn.decls, next) && sn.decls[next]) || []).concat(
              (hasProperty(sn.type_decls, next) && sn.type_decls[next]) || []
            )
          : []
      );
    },
    [state.stack[0].sn]
  );
}

export function find_type_by_name(state: ProgramStateAnalysis, name: string) {
  const sns = find_by_name(state, name);
  if (!sns.length) throw new Error(`Didn't find any state nodes for ${name}`);

  return sns.reduce<ExactOrUnion>(
    (result, sn) => {
      unionInto(result, typeFromTypeStateNode(state, sn, false));
      return result;
    },
    { type: TypeTag.Never }
  );
}

export function assertNonNull<T>(
  obj: T,
  message?: string
): asserts obj is NonNullable<T> {
  assert.isNotNull(obj, message);
}

export function assertArray<T>(
  obj: unknown,
  message?: string
): asserts obj is T[] {
  assert.isArray(obj, message);
}
