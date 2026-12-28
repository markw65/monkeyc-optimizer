import { expect } from "chai";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { formatAst } from "../../src/api";
import { optimizeMonkeyC } from "../../src/mc-rewrite";
import { negativeFixups } from "../../src/negative-fixups";
import {
  BuildConfig,
  Diagnostic,
  FilesToOptimizeMap,
} from "../../src/optimizer-types";

function buildStubApiMir() {
  const byModule: Record<string, string[]> = {};
  negativeFixups.forEach((entry) => {
    const [, mod, name] = entry.split(".");
    if (!byModule[mod]) {
      byModule[mod] = [];
    }
    byModule[mod].push(name);
  });
  const extraModules = Object.entries(byModule)
    .map(
      ([mod, names]) =>
        `  module ${mod} {\n${names.map((n) => `    const ${n} = 1;`).join("\n")}\n  }`
    )
    .join("\n");

  return `
module Toybox {
  module Lang {
    class Object {}
    class Number {
      function format(fmt as String) as String {}
    }
    class Float {}
    class Double {}
    class Long {}
    class Char {}
    class Boolean {}
    class String {}
    class Symbol {}
    class Array {}
    class Dictionary {}
    class Method {}
  }
  module Time {
    const FORMAT_SHORT = 0;
    class Moment {}
    function now() as Moment {}
    module Gregorian {
      class Info {
        var hour as Lang.Number;
        var min as Lang.Number;
        var sec as Lang.Number;
      }
      function info(moment as Moment, format as Lang.Number) as Info {}
    }
  }
  module System {
    function getTimer() as Lang.Number {}
    function println(val as Lang.Object?) as Void {}
  }
${extraModules}
}
`;
}

const baseConfig: BuildConfig = {
  trustDeclaredTypes: true,
  propagateTypes: true,
  checkTypes: "WARNING",
};

const timeFormatDecls = `
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;

(:inline)
function timeFormat(moment as Moment) as String {
    var time = Time.Gregorian.info(moment as Moment, Time.FORMAT_SHORT);
    return time.hour.format("%02d") + ':' + time.min.format("%02d") + ':' + time.sec.format("%02d");
}
`;

export function inlineDiagnosticTests() {
  let sdkDir: string;

  before(async () => {
    const tmpDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "connectiq-sdk-7.0.0-")
    );
    await fs.mkdir(path.join(tmpDir, "bin"), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, "bin", "api.mir"),
      buildStubApiMir(),
      "utf8"
    );
    sdkDir = `${tmpDir.replace(/\\/g, "/")}/`;
  });

  after(async () => {
    if (sdkDir) {
      await fs.rm(sdkDir, { recursive: true, force: true });
    }
  });

  async function optimizeFiles(
    files: Record<string, string>,
    extraConfig: BuildConfig = {}
  ): Promise<{
    outputs: Record<string, string>;
    diagnostics: Record<string, Diagnostic[]>;
  }> {
    const fnMap: FilesToOptimizeMap = Object.fromEntries(
      Object.entries(files).map(([filename, source]) => [
        filename,
        {
          name: filename,
          monkeyCSource: source,
          output: "",
          excludeAnnotations: {},
          barrel: "",
        },
      ])
    );
    const result = await optimizeMonkeyC(fnMap, {}, undefined, {
      ...baseConfig,
      ...extraConfig,
      sdkPath: sdkDir,
    });
    const outputs: Record<string, string> = {};
    for (const filename of Object.keys(files)) {
      outputs[filename] = await formatAst(fnMap[filename].ast!);
    }
    return {
      outputs,
      diagnostics: result.diagnostics ?? {},
    };
  }

  async function optimize(
    source: string,
    extraConfig: BuildConfig = {}
  ): Promise<{ output: string; diagnostics: Diagnostic[] }> {
    const filename = "Prettier.mc";
    const { outputs, diagnostics } = await optimizeFiles(
      { [filename]: source },
      extraConfig
    );
    return {
      output: outputs[filename],
      diagnostics: diagnostics[filename] ?? [],
    };
  }

  it("suppresses inline warnings inside an unreferenced (:inline) function", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function timeFormatMs() as String {
    return timeFormat(Time.now()) + '.' + (System.getTimer() % 1000).format("%03d");
}

(:keep)
function logRelease(msg as String?) as Void {
    var time = timeFormat(Time.now());
    System.println(time + " " + msg);
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("function timeFormatMs");
    expect(
      diagnostics.filter((d) => d.message.includes("While inlining timeFormat"))
    ).to.deep.equal([]);
  });

  it("emits no diagnostics when iterateOptimizer removes both dead (:inline) functions", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function timeFormatMs() as String {
    return timeFormat(Time.now()) + '.' + (System.getTimer() % 1000).format("%03d");
}

(:keep)
function logRelease(msg as String?) as Void {
    var time = timeFormat(Time.now());
    System.println(time + " " + msg);
}
`;
    const { output, diagnostics } = await optimize(source, {
      iterateOptimizer: true,
    });
    expect(output).to.not.include("function timeFormatMs");
    expect(output).to.not.include("function timeFormat");
    expect(diagnostics).to.deep.equal([]);
  });

  it("suppresses inline warnings inside an unreferenced non-inline function", async () => {
    const source = `
${timeFormatDecls}
function unusedCaller() as String {
    return timeFormat(Time.now()) + '.';
}

(:keep)
function logRelease(msg as String?) as Void {
    var time = timeFormat(Time.now());
    System.println(time + " " + msg);
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("function unusedCaller");
    expect(
      diagnostics.filter((d) => d.message.includes("While inlining timeFormat"))
    ).to.deep.equal([]);
  });

  it("still emits inline warnings for a reachable caller in an unsupported context", async () => {
    const source = `
${timeFormatDecls}
(:keep)
function logReleaseWithMs(msg as String?) as Void {
    System.println(timeFormat(Time.now()) + '.' + msg);
}
`;
    const { diagnostics } = await optimize(source);
    const inlineWarnings = diagnostics.filter((d) =>
      d.message.includes("While inlining timeFormat")
    );
    expect(inlineWarnings).to.have.lengthOf(1);
    expect(inlineWarnings[0].message).to.include(
      "This function can only be inlined in statement, assignment, if or return contexts"
    );
  });

  it("suppresses warnings in dead callers while keeping warnings in live callers in the same file", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function deadTimeFormatMs() as String {
    return timeFormat(Time.now()) + '.' + (System.getTimer() % 1000).format("%03d");
}

(:keep)
function liveBadCaller(msg as String?) as Void {
    System.println(timeFormat(Time.now()) + '.' + msg);
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("function deadTimeFormatMs");
    const inlineWarnings = diagnostics.filter((d) =>
      d.message.includes("While inlining timeFormat")
    );
    expect(inlineWarnings).to.have.lengthOf(1);
    const liveLine =
      source.split("\n").findIndex((l) => l.includes("System.println")) + 1;
    expect(inlineWarnings[0].loc.start.line).to.equal(liveLine);
  });

  it("keeps the inlined callsite warning when a live caller inlines a helper whose nested call still cannot be inlined", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function middleHelper() as String {
    return "prefix:" + timeFormat(Time.now());
}

(:keep)
function liveCaller() as Void {
    var s = middleHelper();
    System.println(s);
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("function middleHelper");
    const inlineWarnings = diagnostics.filter((d) =>
      d.message.includes("While inlining timeFormat")
    );
    expect(inlineWarnings).to.have.lengthOf(1);
    const callLine =
      source
        .split("\n")
        .findIndex((l) => l.includes("var s = middleHelper()")) + 1;
    expect(inlineWarnings[0].loc.start.line).to.equal(callLine);
    expect(inlineWarnings[0].related).to.have.lengthOf(1);
    expect(inlineWarnings[0].related![0].message).to.include("middleHelper");
  });

  it("suppresses inline warnings in an inlined helper once its nested call succeeds after inlining", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function middleHelper() as String {
    return timeFormat(Time.now()) + ".";
}

(:keep)
function liveCaller() as Void {
    var s = middleHelper();
    System.println(s);
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("function middleHelper");
    expect(
      diagnostics.filter((d) => d.message.includes("While inlining timeFormat"))
    ).to.deep.equal([]);
  });

  it("suppresses inline warnings in dead branches eliminated after inlining", async () => {
    const source = `
${timeFormatDecls}
(:inline)
function getFalse() as Boolean {
    var x = false;
    return x;
}

(:keep)
function liveWithDeadBranch() as Void {
    var flag = getFalse();
    if (flag) {
        System.println(timeFormat(Time.now()) + ".");
    }
}
`;
    const { output, diagnostics } = await optimize(source);
    expect(output).to.not.include("System.println");
    expect(
      diagnostics.filter((d) => d.message.includes("While inlining timeFormat"))
    ).to.deep.equal([]);
  });

  describe("cross-file inlining diagnostics", () => {
    for (const iterateOptimizer of [false, true]) {
      it(`attributes live cross-file inlined warning to caller file even with overlapping offsets (iterateOptimizer=${iterateOptimizer})`, async () => {
        const fileA = `import Toybox.Lang;
import Toybox.Time;

(:inline)
function timeFormat(moment as Moment) as String {
    var time = Time.Gregorian.info(moment as Moment, Time.FORMAT_SHORT);
    return time.hour.format("%02d") + ':' + time.min.format("%02d") + ':' + time.sec.format("%02d");
}

(:inline)
function middleHelper() as String {
    return "prefix:" + timeFormat(Time.now());
}
`;
        const fileB = `import Toybox.Lang;
import Toybox.System;
// pad so liveCaller call offset overlaps middleHelper in A.mc
// 01234567890123456789012345678901234567890123456789012345678901234567890123456789
// 01234567890123456789012345678901234567890123456789012345678901234567890123456789
(:keep)
function liveCaller() as Void {
    var s = middleHelper();
    System.println(s);
}
`;
        const middleStart = fileA.indexOf("function middleHelper");
        const middleEnd = fileA.length;
        const callOffset = fileB.indexOf("var s = middleHelper()");
        expect(callOffset).to.be.greaterThanOrEqual(middleStart);
        expect(callOffset).to.be.lessThanOrEqual(middleEnd);

        const { outputs, diagnostics } = await optimizeFiles(
          { "A.mc": fileA, "B.mc": fileB },
          { iterateOptimizer }
        );
        expect(outputs["A.mc"]).to.not.include("function middleHelper");
        const warningsA = (diagnostics["A.mc"] ?? []).filter((d) =>
          d.message.includes("While inlining timeFormat")
        );
        const warningsB = (diagnostics["B.mc"] ?? []).filter((d) =>
          d.message.includes("While inlining timeFormat")
        );
        expect(warningsA).to.deep.equal([]);
        expect(warningsB).to.have.lengthOf(1);
        expect(warningsB[0].loc.source).to.equal("B.mc");
        const callLine =
          fileB
            .split("\n")
            .findIndex((l) => l.includes("var s = middleHelper()")) + 1;
        expect(warningsB[0].loc.start.line).to.equal(callLine);
        expect(warningsB[0].related).to.have.lengthOf(1);
        expect(warningsB[0].related![0].loc.source).to.equal("A.mc");
        expect(warningsB[0].related![0].message).to.include("middleHelper");
      });

      it(`suppresses dead cross-file inlined warning even when caller offsets do not overlap helper file (iterateOptimizer=${iterateOptimizer})`, async () => {
        const fileA = `import Toybox.Lang;
import Toybox.Time;

(:inline)
function timeFormat(moment as Moment) as String {
    var time = Time.Gregorian.info(moment as Moment, Time.FORMAT_SHORT);
    return time.hour.format("%02d") + ':' + time.min.format("%02d") + ':' + time.sec.format("%02d");
}

(:inline)
function middleHelper() as String {
    return "prefix:" + timeFormat(Time.now());
}
`;
        const padding = " ".repeat(400);
        const fileB = `${padding}
import Toybox.Lang;
import Toybox.System;

function deadCaller() as Void {
    var s = middleHelper();
    System.println(s);
}
`;
        const callOffset = fileB.indexOf("var s = middleHelper()");
        expect(callOffset).to.be.greaterThan(fileA.length);

        const { outputs, diagnostics } = await optimizeFiles(
          { "A.mc": fileA, "B.mc": fileB },
          { iterateOptimizer }
        );
        expect(outputs["A.mc"]).to.not.include("function middleHelper");
        expect(outputs["B.mc"]).to.not.include("function deadCaller");
        const allInlineWarnings = Object.values(diagnostics)
          .flat()
          .filter((d) => d.message.includes("While inlining timeFormat"));
        expect(allInlineWarnings).to.deep.equal([]);
        if (iterateOptimizer) {
          expect(outputs["A.mc"]).to.not.include("function timeFormat");
          expect(Object.values(diagnostics).flat()).to.deep.equal([]);
        }
      });
    }
  });
}
