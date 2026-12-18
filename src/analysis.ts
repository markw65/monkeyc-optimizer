import * as path from "path";
import { hasProperty, resolveDiagnosticsMap } from "./api";
import { JungleQualifier, JungleResourceMap, Target } from "./jungles";
import { manifestProducts } from "./manifest";
import { analyze, getFileASTs } from "./mc-rewrite";
import { reportMissingSymbols } from "./missing-symbols";
import {
  Analysis,
  BuildConfig,
  Diagnostic,
  ExcludeAnnotationsMap,
  ExcludeMap,
  FilesToOptimizeMap,
  PreAnalysis,
  ProductInfo,
} from "./optimizer-types";
import { pragmaChecker } from "./pragma-checker";
import { getMaskForProduct, getProductFullMask } from "./product-helpers";
import { DeviceInfo, getDeviceInfo, xmlUtil } from "./sdk-util";
import { analyze_module_types } from "./type-flow/module-types";
import { globa } from "./util";

export function relative_path_no_dotdot(relative: string) {
  return relative.replace(
    /^(\.\.[\\/])+/,
    (str) => `__${"dot".repeat(str.length / 3)}__${str.slice(-1)}`
  );
}

type GlobCache = Map<string, Promise<string[]>>;
function globCache(pattern: string, workspace: string, cache?: GlobCache) {
  const key = pattern + "::" + workspace;
  const cached = cache?.get(key);
  if (cached) return cached;
  const result = globa(pattern, { cwd: workspace, mark: true });
  if (cache) cache.set(key, result);
  return result;
}

async function filesFromPaths(
  workspace: string,
  buildDir: string,
  inPaths: string[] | null | undefined,
  extension: string,
  cache?: GlobCache
) {
  const filter = buildDir.startsWith(workspace);
  const paths = (
    await Promise.all(
      inPaths?.map((pattern) =>
        globCache(pattern, workspace, cache).then((paths) =>
          paths.map((p) => ({
            path: p,
            filter:
              filter &&
              ((p.endsWith("/") && extension === ".mc") ||
                /^\*\*[\\/]\*\.mc$/i.test(path.relative(workspace, pattern))),
          }))
        )
      ) || []
    )
  ).flat();

  const files = await Promise.all(
    paths.map((result) =>
      result.path.endsWith("/")
        ? globCache(`${result.path}**/*${extension}`, workspace, cache).then(
            (paths) =>
              paths.map((path) => ({
                path,
                filter: result.filter,
              }))
          )
        : result
    )
  );
  const buildDirNormalized = buildDir.replace(/\\/g, "/");
  return {
    files: files
      .flat()
      .filter(
        (file) =>
          file.path.endsWith(extension) &&
          (!file.filter || !file.path.startsWith(buildDirNormalized))
      )
      .map(({ path }) => path),
    paths: paths
      .filter(({ path }) => path.endsWith("/"))
      .map(({ path }) => path),
  };
}

export async function fileInfoFromConfig(
  workspace: string,
  buildDir: string,
  output: string,
  buildConfig: JungleQualifier,
  extraExcludes: ExcludeAnnotationsMap,
  barrel: string,
  cache?: GlobCache
): Promise<PreAnalysis> {
  const { files, paths } = await filesFromPaths(
    workspace,
    buildDir,
    buildConfig.sourcePath,
    ".mc",
    cache
  );

  const { files: personalityFiles } = await filesFromPaths(
    workspace,
    buildDir,
    buildConfig.personality,
    ".mss",
    cache
  );

  const excludeAnnotations = Object.assign(
    buildConfig.excludeAnnotations
      ? Object.fromEntries(
          buildConfig.excludeAnnotations.map((ex) => [ex, true])
        )
      : {},
    extraExcludes
  );

  return {
    fnMap: Object.fromEntries(
      files
        .filter(
          (file) =>
            !buildConfig.sourceExcludes ||
            !buildConfig.sourceExcludes.includes(file)
        )
        .concat(personalityFiles)
        .map((file) => [
          file,
          {
            name: file,
            output: path.join(
              output,
              relative_path_no_dotdot(path.relative(workspace, file))
            ),
            barrel,
            excludeAnnotations,
          },
        ])
    ),
    paths: paths.filter((path) => path.endsWith("/")),
  };
}

function getRecommendedBaseSourcePath(
  rootDir: string,
  filePaths: string[]
): Set<string> | false {
  const absoluteRoot = path.resolve(rootDir);
  const results: Set<string> = new Set();

  for (const filePath of filePaths) {
    const absolutePath = path.resolve(filePath);
    const relative = path.relative(absoluteRoot, absolutePath);

    // Ensure the file is inside the root, and ignore the root directory itself
    const isContained =
      relative && !relative.startsWith("..") && !path.isAbsolute(relative);

    if (isContained) {
      // Check if the file is directly inside the root (no subdirectories)
      if (!relative.includes(path.sep)) {
        return false;
      } else {
        // Isolate the first subdirectory segment
        const firstSegment = relative.split(path.sep)[0];
        results.add(path.join(absoluteRoot, firstSegment));
      }
    }
  }

  // Optional: Remove duplicate entries if multiple files share a root or subdirectory
  return results;
}

export async function getProjectAnalysisHelper(
  targets: Target[],
  analysis: PreAnalysis | null,
  manifestXML: xmlUtil.Document,
  options: BuildConfig,
  devices?: DeviceInfo
): Promise<Analysis | PreAnalysis> {
  type TargetInfo = PreAnalysis & { products: bigint };
  const targetInfoMap: Map<string, TargetInfo> = new Map();
  const workspace = options.workspace ?? process.cwd();
  const outputPath = options.outputPath ?? "bin/optimized";
  const sourceKeys: Set<string> = new Set();
  const cache: GlobCache = new Map();

  if (!devices) {
    devices = await getDeviceInfo();
  }
  const productInfo: ProductInfo = {
    productMap: new Map(),
    excludeMap: new Map(),
    devices,
    productOverrides: new Map(),
    productOverrideSets: new Map(),
  };

  const addProducts = (info: TargetInfo, product?: string) => {
    if (!product) return;
    info.products =
      info.products | getMaskForProduct(productInfo, product, true);
  };

  const addTargetInfo = async (
    name: string,
    product: string,
    qualifier: JungleQualifier,
    root: string
  ) => {
    const sourceKey = (qualifier.sourcePath ?? []).sort().join("::");
    const key =
      name +
      ":::" +
      sourceKey +
      ":::" +
      (qualifier.personality ?? []).sort().join("::") +
      ":::" +
      (qualifier.excludeAnnotations ?? []).sort().join("::");

    const existing = targetInfoMap.get(key);
    if (existing) {
      addProducts(existing, product);
      return;
    }
    if (name === "") {
      sourceKeys.add(sourceKey);
    }
    const newAnalysis: TargetInfo = {
      fnMap: {},
      paths: [],
      products: 0n,
    };
    addProducts(newAnalysis, product);
    targetInfoMap.set(key, newAnalysis);
    const preAnalysis = await fileInfoFromConfig(
      root,
      path.resolve(workspace, outputPath ?? "bin/optimized"),
      workspace,
      qualifier,
      {},
      name,
      cache
    );
    targetInfoMap.set(key, { ...preAnalysis, products: newAnalysis.products });
  };

  await Promise.all(
    targets
      .map(({ product, qualifier }) =>
        addTargetInfo("", product, qualifier, workspace)
      )
      .concat(
        targets.flatMap(({ product, qualifier }) => {
          if (!qualifier.barrelMap) return [];
          return Object.entries(qualifier.barrelMap).map(([name, bm]) =>
            addTargetInfo(
              name,
              product,
              bm.qualifier,
              path.dirname(bm.jungles[0])
            )
          );
        })
      )
  );

  const outputDir = path.resolve(workspace, outputPath);
  const jungleDir = path.dirname(
    path.resolve(
      workspace,
      (options.jungleFiles ?? "monkey.jungle").split(";")[0]
    )
  );

  const [allIncludeOutput, someIncludeOutput] = Array.from(sourceKeys).reduce(
    (cur, key) => {
      if (!cur[0] && cur[1]) return cur;
      const includesOutputdir = key.split("::").map((pattern) => {
        const canonical = pattern.replace(/([\\/])\*\*[\\/]\*\.mc$/i, "$1");
        const relative = path.relative(canonical, outputDir);
        return !relative.startsWith("..") && !path.isAbsolute(relative);
      });
      cur[0] = cur[0] && includesOutputdir.every((x) => x);
      cur[1] = cur[1] || includesOutputdir.some((x) => x);
      return cur;
      //!key.includes("::") && key.replace(/\\/g, "/") === defaultBaseSource;
    },
    [true, false]
  );

  const baseSourcePaths = allIncludeOutput
    ? Array.from(targetInfoMap).reduce<Set<string> | false>(
        (cur, [key, result]) => {
          if (cur === false || !key.startsWith(":::")) {
            return cur;
          }

          const rec = getRecommendedBaseSourcePath(
            workspace,
            Object.keys(result.fnMap).filter((n) => /\.mc$/i.test(n))
          );

          if (rec === false) {
            return false;
          }

          rec.forEach((n) => cur.add(n));
          return cur;
        },
        new Set()
      )
    : someIncludeOutput
      ? false
      : null;

  const recommendedBaseSourcePath =
    baseSourcePaths &&
    Array.from(baseSourcePaths)
      .map((p) => path.relative(jungleDir, p))
      .join(";");

  type CombinedInfo = {
    fnMap: FilesToOptimizeMap;
    pathSet: Set<string>;
    excludeMap: ExcludeMap;
  };
  const result = Array.from(targetInfoMap.values()).reduce<CombinedInfo>(
    (cur, result) => {
      const entries = Object.entries(result.fnMap);
      if (entries.length) {
        entries.forEach(([key, value]) => {
          let fnMapEntry = cur.fnMap[key];
          if (fnMapEntry) {
            if (fnMapEntry.barrel !== value.barrel) {
              fnMapEntry = cur.fnMap[key + "::" + value.barrel] = value;
            }
          } else {
            fnMapEntry = cur.fnMap[key] = value;
          }
          fnMapEntry.productMask =
            (fnMapEntry.productMask ?? 0n) | result.products;
        });
        // every fnMapEntry has the same set of excludeAnnotations, so pick the
        // first one
        const excludeAnnotations = entries[0][1].excludeAnnotations;
        Object.keys(excludeAnnotations).forEach((exclude) =>
          cur.excludeMap.set(
            exclude,
            (cur.excludeMap.get(exclude) ?? 0n) | result.products
          )
        );
      }
      result.paths.forEach((p) => cur.pathSet.add(p));
      return cur;
    },
    { fnMap: {}, pathSet: new Set(), excludeMap: productInfo.excludeMap }
  );
  const { fnMap } = result;
  if (!Object.keys(fnMap).length) {
    throw new Error(
      `No valid devices found in manifest. Found ${
        manifestProducts(manifestXML)
          .map((p) => `'${p}'`)
          .join(", ") || "no products"
      }`
    );
  }
  const paths = Array.from(result.pathSet);

  // release is 0b0101...0101
  const release = getProductFullMask(productInfo) / 3n;
  // debug is 0b1010...1010
  const debug = release << 1n;
  productInfo.excludeMap.set("release", release);
  productInfo.excludeMap.set("debug", debug);

  Object.values(fnMap).forEach((v) => (v.excludeAnnotations = {}));

  if (analysis) {
    Object.entries(fnMap).forEach(([k, v]) => {
      if (hasProperty(analysis.fnMap, k)) {
        const old = analysis.fnMap[k];
        if (old.monkeyCSource) v.monkeyCSource = old.monkeyCSource;
        if (old.ast) v.ast = old.ast;
      }
    });
  }

  await getFileASTs(fnMap);

  const resourcesMap: Record<string, JungleResourceMap> = {};
  const addResources = (
    name: string,
    resources: JungleResourceMap | null | undefined
  ) => {
    if (!resources) return;
    if (!hasProperty(resourcesMap, name)) {
      resourcesMap[name] = { ...resources };
    } else {
      Object.assign(resourcesMap[name], resources);
    }
  };
  targets.forEach((target) => {
    addResources("", target.qualifier.resourceMap);
    if (target.qualifier.barrelMap) {
      Object.entries(target.qualifier.barrelMap).forEach(([key, value]) =>
        addResources(key, value.resources)
      );
    }
  });

  return {
    ...(await getFnMapAnalysis(
      fnMap,
      resourcesMap,
      manifestXML,
      options,
      productInfo
    )),
    paths,
    ...(recommendedBaseSourcePath != null && { recommendedBaseSourcePath }),
  };
}

export async function getFnMapAnalysis(
  fnMap: FilesToOptimizeMap,
  resourcesMap: Record<string, JungleResourceMap>,
  manifestXML: xmlUtil.Document,
  options: BuildConfig,
  productInfo?: ProductInfo
) {
  const state = await analyze(
    fnMap,
    resourcesMap,
    manifestXML,
    options,
    true,
    productInfo
  );
  state.analysisOnly = true;

  const typeMap = await analyze_module_types(state);
  if (Object.values(fnMap).every(({ ast }) => ast != null)) {
    await reportMissingSymbols(state, options, typeMap);
  }

  const diagnostics: Record<string, Diagnostic[]> | undefined =
    state.diagnostics && (await resolveDiagnosticsMap(state.diagnostics));

  if (state.config?.checkBuildPragmas) {
    for (const f of Object.values(fnMap)) {
      if (f.ast) {
        await pragmaChecker(state, f.ast, diagnostics?.[f.name]);
      }
    }
  }

  return {
    fnMap,
    state,
    typeMap,
    productInfo,
  };
}

export async function generateDebugProductinfo(
  fnMap: FilesToOptimizeMap
): Promise<ProductInfo | undefined> {
  const productInfo: ProductInfo = {
    devices: await getDeviceInfo(),
    excludeMap: new Map(),
    productMap: new Map(),
    productOverrides: new Map(),
    productOverrideSets: new Map(),
  };
  Object.values(fnMap).forEach((f) => {
    if (f.parserError) throw f.parserError;
    if (!f.ast) throw new Error(`Missing ast for ${f.name}`);
    const comments = f.ast?.comments;
    if (!comments) return;
    let productMask = 0n;
    comments.forEach((comment) => {
      if (comment.type !== "Line") return;
      const match = comment.value.match(/^\s*@product\s+(\w+)\s*((\w|,)*)\s*$/);
      if (!match) return;
      const product = match[1];
      const mask = getMaskForProduct(productInfo, product, true);
      productMask |= mask;
      const excludes = match[2]?.split(/\s*,\s*/).filter((s) => s.length);
      excludes?.forEach((exclude) => {
        productInfo.excludeMap.set(
          exclude,
          (productInfo.excludeMap.get(exclude) ?? 0n) | mask
        );
      });
    });
    if (productMask) {
      f.productMask = productMask;
    }
  });
  return productInfo.productMap.size ? productInfo : undefined;
}
