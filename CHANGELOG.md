# Change Log

All notable changes to the "monkeyc-optimizer" package will be documented in this file.

### 1.2.17

- Fix a bug where product masks could leak from one function to another, causing incorrect dead code diagnostics

### 1.2.16

- Fix bug merging equiv sets - Fixes [#99](https://github.com/markw65/monkeyc-optimizer/issues/99)
- Fix signedness of ipush1 argument - Fixes [#98](https://github.com/markw65/monkeyc-optimizer/issues/98)
- Post build optimizer (various attempts to improve array initialization after Garmin banned the existing optimization on their store)
  - Remove aputvs that write the value that's already stored
  - Add removeDeadAllocs pass
  - Add a deferPops pass to make more constants available via dup
- Fix a bug preventing links for Toybox enums in the vscode extension
- Fix a bug breaking analysis after removing a device from the manifest in the extension

### 1.2.15

- Disable some post optimizer optimizations that were triggering a newly added security check in Garmin's store
- Fix an issue that could cause code to be incorrectly marked as not used
- Fix an issue that could prevent code from being identified as not used

### 1.2.14

- Update to [@markw65/prettier-plugin-monkeyc@1.0.71](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1071)
  - Tweaks to make estree-types.ts match the peggy output
  - Fix some issues printing intermediate optimized code sent from @markw65/monkeyc-optimizer's debug traces
  - expose estree-types directly via @markw65/prettier-plugin-monkeyc/mctree
- Make device specific analysis more precise
- Take account of api-versions for Toybox entries
- Implement proper has analysis, including type refinement and dead code identification

### 1.2.13

- Fix a race condition in analysis that could cause some diagnostics to go missing. Did not
  affect optimization (or diagnostics from optimization).

### 1.2.12

- Don't report errors in functions that aren't included in the build.
- Include the reason when inline functions aren't removed from the program
- Better function call analysis
- Make analysis iterate to convergence
- Fix a bug in mayBeCalled that could cause same-named functions to not be removed
- Take account of function overrides when removing unused functions
- Issue diagnostics for functions that are excluded by the build rules

### 1.2.11

- Fix yet more device specific analysis issues.
- Be more permissive about the types of literal Arrays and Dictionaries.
- Fix a bug that resulted in safe renames either being refused, or prompting for each change.

### 1.2.10

- Fix device specific declarations for enums

### 1.2.9

- Fix a bug handling `catch (ex instanceof Foo)` where the type of ex would still be unknown in the catch block
- Fix a typo that could result in suboptimal type propagation in rare edge cases
- Make the analyzer aware of device specific declarations

### 1.2.8

- Add `:force_dce` anotation which will cause a method to be removed as long as there are no direct calls to it.
- Fix a bug involving recursive typedefs that could cause a stack overflow and prevent the optimizer/analyzer from completing.

### 1.2.7

- Ignore missing `FontSet`s in cft-font-info
- Add support for TrueType fonts in cft-font-info (making it a misnomer)

### 1.2.6

- Fix parsing of utf BOM in xml files.

### 1.2.5

- Add diagnostics for null dereferences in member expressions
- Fix the heuristics for insertion points, and improve call effect analysis in PRE (Fixes [#94](https://github.com/markw65/monkeyc-optimizer/issues/94#top))

### 1.2.4

- Select the sizeBasedPRE cost model per device class (Fixes [#90](https://github.com/markw65/monkeyc-optimizer/issues/90#top))
- Add preserveNullAssignments to keep explicit x = null releases (Fixes #[91](https://github.com/markw65/monkeyc-optimizer/issues/91#top))

### 1.2.3

- Copy complications.json in the post build optimizer
- Fix links generated for [$.Toybox](https://developer.garmin.com/connect-iq/api-docs/index.html)
- Fix pred removal for blocks with duplicate edges to one successor
- Include all codegen-affecting options in the regeneration cache check
- Fix the build on Windows: spawn npx.cmd through a shell

### 1.2.2

- Add `isApplicationManifest` helper function.

### 1.2.1

- Add `recommendedBaseSourcePath` to analysis result, to indicate what needs changing to exclude the `bin/optimized` directory.

### 1.2.0

- Adds `sdkPath` and `connectIQPath` to `BuildConfig`. Various exported methods (such as getSdkPath) get optional config parameters so they can access `sdkPath` and `connectIQPath`, but the API should be backward compatibile.

### 1.1.103

- Include the .prg Header in the result of readPrg, so that the extension can report glance and background sizes.

### 1.1.102

- Fix an issue where PRE could insert a local assignment after a bytecode that could throw, even though the local might be used in the catch block.

### 1.1.101

- Update to [@markw65/prettier-plugin-monkeyc@1.0.69](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1069)
  - Update exported types to indicate that `Method.returnType` is optional
- Fix a crash handling `Method` types with no return type
- If a `Toybox` function takes an `interface` parameter, and the function is called, mark all methods in the `interface` as used.

### 1.1.100

- Update to [@markw65/prettier-plugin-monkeyc@1.0.68](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1068)
  - Fix a bug where comments in a class declaration would get duplicated when the class was formatted.

- Add an option to hide `debug` info when generating human readable types. Used by the extension for generating hover text.

### 1.1.99

- Update to [@markw65/prettier-plugin-monkeyc@1.0.67](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1067)
  - Fix a bug where `function f() as /* comment */ T` could get formatted as `function f() as (/* comment */ T)`, which doesn't parse.
  - Fix [Issue #8](https://github.com/markw65/prettier-plugin-monkeyc/issues/8)
    - Wrap `class E extends T {` if it exceeds the line length by indenting `extends T` on a new line, and breaking again before `{`
    - When `var v as T;` wraps after the `as`, indent the `T`
    - Wrap `function f() as T {` after `as` if it would exceed the line length.
- Add missing code references from `button` resources, so that Delegate functions don't get removed.

### 1.1.98

- Add support for `monkeyC.javaPath`. Fixes [#82](https://github.com/markw65/monkeyc-optimizer/issues/82#top)

### 1.1.97

- Fix [$ has :UNDEFINED error (#79)](https://github.com/markw65/monkeyc-optimizer/issues/79#top)
- Fix ["Generate Optimized Project" issue due to inlining code into another class (#76)](https://github.com/markw65/monkeyc-optimizer/issues/76#top)
- Fix ["Generate Optimized Project" produces code with syntax error (#77)](https://github.com/markw65/monkeyc-optimizer/issues/77#top)

### 1.1.96

- Update to [@markw65/prettier-plugin-monkeyc@1.0.66](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1066)
  - Insert a single space after the comma in a list of exclusions if there was at least one space already.
- Fix [Minor documentation issue regarding running the optimizer via the command line](https://github.com/markw65/monkeyc-optimizer/issues/68)
- Fix ["Export Optimized Project" fails with "doc.processRefs is not a function"](https://github.com/markw65/monkeyc-optimizer/issues/69)
- Fix ["Export Optimized Project" fails if extended code takes up more than one page](https://github.com/markw65/monkeyc-optimizer/issues/70)
- Fix ["Undefined symbol" due to variable resolution issue in jungle file](https://github.com/markw65/monkeyc-optimizer/issues/71)

### 1.1.95

- Fix a regression introduced in `1.1.94`
- Fix lookup of calls in data flow to ignore locals
- Revert a fix I put in to match [a Garmin bug](https://forums.garmin.com/developer/connect-iq/i/bug-reports/relative-paths-in-local-variables-in-jungle-files-are-resolved-incorrectly) since that bug was fixed in `Sdk-8.0.0`.

### 1.1.94

- Update to [@markw65/prettier-plugin-monkeyc@1.0.65](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1065)
  - Fix an issue that prevented a blank line after a catch block being preserved
  - Replace a horribly inefficient regex with a loop to avoid stack overflows when `@markw65/monkeyc-optimizer` tries to write large files.

- Compute and use FunctionInfo during analysis pass
- Better interference analysis for computed MemberDeclarations

### 1.1.93

- Update to [@markw65/prettier-plugin-monkeyc@1.0.64](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1064)
  - Fixes incompatibilities with `prettier@3.7.0` and later
- Update to prettier3.x for testing/development purposes, since that's what's in use almost everywhere now
- Add support for Extended Code Spaces in the post build optimizer.
  - This just fixes some assertions, and makes sure that various tables get updated correctly. It doesn't yet optimize the code in the Extended Code Space.

### 1.1.92

- Get rid of yazl, yauzl and extract-zip, and uze 7z-wasm instead.
- Fix some issues causing 7z-wasm to fail on Windows.

### 1.1.91

- Update the post build optimizer to use 7zip to unpack `.iq` files for compatibility with sdk-8.4.0
- Another fix for the bug that could result in infinite recursion when computing the union or intersection of two types involving typedefs

### 1.1.90

- Fix a bug that could result in infinite recursion when computing the union or intersection of two types involving typedefs
- Fix a bug where the inferred type of `[ null ]` was tuple containing `Object?`.

### 1.1.89

- Fix error determining whether or not to generate a SHA256 signature, so that things start working with sdk-8.2.2 again

### 1.1.88

- Fix output of cft-font-info
  - When I refactored the code to avoid holding everything in memory at once, I inadvertently changed the format. This restores the original format, and adds a flag to enable the incorrect format, just in case someone's relying on it.
- Update to [@markw65/prettier-plugin-monkeyc@1.0.61](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1061)
  - Allow semi-colons after expression-statements, and uncontrolled block-statements to match Garmin's parser.

- Fix a crash when no valid products are found in the manifest (Fixes [prettier-extension-monkeyc#19](https://github.com/markw65/prettier-extension-monkeyc/issues/19))
- Fix various issues with tests so that they pass with 7.4.3, and on windows
- Sdk 7.4.3 started signing `.iq` files with SHA256 in addition to SHA1. For now, the store still accepts files that are only signed with SHA1, but this adds the SHA256 for future proofing.

### 1.1.87

- Update post build optimizer to work with sdk-7.4.3. The manifest file was changed a little with this release, so I had to update the optimizer to match.

### 1.1.86

- Leaving stashed type lists on ArrayExpression and ObjectExpression could confuse the prettier printer, and result in errors when outputing the optimized files. Remove all of them after optimization is done.

### 1.1.85

- Update to [@markw65/prettier-plugin-monkeyc@1.0.60](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1060)
  - Fixes a crash introduced by stashing ArrayExpression/ObjectExpression types on nodes.
- Preserve casts on ArrayExpression and ObjectExpression (Fixes #30)
- Identify more 'obviously safe' reference expressions

### 1.1.84

- Refactor `extraReferenceTypeChecks` and take account of type constraints (fixes #56)
- Clear const and enum caches when an enum is resolved (Fixes #59)
- Apply `extraReferenceTypeChecks` to assignments and return value
- Fix description of extraReferenceTypeChecks in settings (shows a named link, rather than the text of the link)
- Convert enum expressions as array indices to their underlying type (Fixes #55)

### 1.1.83

- Rewrite enums to handle arbitrary unions (Fixes #48)
- Clear typedef cache when an enum is converted to a typedef
- Support barrel qualifiers in personality references (Fixes #54)

### 1.1.82

- Fix type for resource ids that contain refs (Fixes #53)
- Properly represent unions of tuples (Fixes #47)

### 1.1.81

- Make computed lookups in modules smarter (Fixes #51)
- Fix parsing of filenames with a colon (Fixes #52)

### 1.1.80

- Proper fix for union of distinct enum values (the fix in 1.1.79 didn't always work)

### 1.1.79

- Keep better track of enum value types in unions of distinct enums
- Fix an issue that could cause huge amounts of wasted memory, and time, when intersecting class, module or function types.

### 1.1.78

- Consistently use the name of the project directory to name the prg file
- Fix a bug that reported errors for conversions between enums of different types

### 1.1.77

- Fix an infinite recursion issue with nested classes
- Fix a problem analyzing 'instanceof Boolean'

### 1.1.76

- Fix member expression lookup when base type is exact
- Fix path-resolution inside locals in jungle files

### 1.1.75

- Fix issues using personality files from barrels
- Fix issues with enums values as the base of member expressions
- Handle `new` expressions as references to the `initialize` method
- Classes without an explicit `initialize` method get an implicit, empty `initialize`, rather than inheriting the parent's
- Fix `subtypeOf` for function types.
- Update tests to work with sdk-7.2.1 and later

### 1.1.74

- Add refs from drawable-ids to the corresponding drawable (Fixes prettier-extension-monkeyc#20)
- Fix handling of 'identifier' params in resource files (Fixes prettier-extension-monkeyc#21)
- Fix a bug filtering out generated files on Windows (Fixes #45)

### 1.1.73

- Fix an issue formatting body-less class/module/program nodes.

### 1.1.72

- Update to [@markw65/prettier-plugin-monkeyc@1.0.59](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1059)
  - Ignore `resolveType` field in serializeMonkeyC to avoid errors due to cycles.

- Make `evaluate` skip everything except the `body` when processing class, module or function declarations.
- Always fully evaluate expressions in enum initializers.

### 1.1.71

- Fix various import paths so that .d.ts files work

### 1.1.70

- Use formatAstLongLines to avoid line wrapping error messages
- Better handling of calleeObjType when there's no typeMap
- Add special handling for toNumber
- Fix incorrect types in generated rezAsts
- Keep track of all the definition nodes for a module (better support for goto def)
- Run type analysis on module and class scope initializers

### 1.1.69

- Make sure barrel resource references are found.

### 1.1.68

- Fix a race between removing and creating outputPath that could potentially cause a build to fail
- Only ignore jungle paths that resolve to `prettierMonkeyC.outputPath` if the pattern is the default, `**.mc`
- Ignore jungle paths that resolve to `prettierMonkeyC.outputPath`, rather than `bin`.
- Prevent infinite recursion with cyclic Class graphs. Now gives sensible error messages, and doesn't crash
- Record barrel paths in build dependencies, so that rebuilding a barrel will cause a re-run of the live analysis
- Add the jungle as the source file for "unresolved barrel" errors. Lets you know which project caused the error.

### 1.1.67

- Use the type of a variable, when known, if its the base of a lookup (fixes #35)
- Add strictTypeCheck option
- Make getProjectAnalysis more forgiving when there are syntax errors (fixes #17)

### 1.1.66

- Match Garmin's handling of add and addAll for tuples (fixes #38)
- Add preSkipLiterals option (workaround for part of #38)
- Remove casts when an enum is replaced by a typedef (Fixes #44)

### 1.1.65

- Fix lookup scopes for tuples and object literals (fixes #39)
- Fix a race creating the output directory
- Don't put system personality files in barrel namespace (partial fix for #40)
- Fix 'illegal argument' error with multi-line personality attributes (partial fix for #40)
- Fix filtering of source files in compiled barrels in analysis mode (fixes #41)
- Fix lookup of Barrel qualified names in resource references (fixes #43)

### 1.1.64

- Pull all relevent config options from any found settings files
- Look for a .code-workspace file, starting from the project folder and working upwards. Pull settings from it if found.
- Update the example code in the README to fix some nits.

### 1.1.63

- Fixes #31 again, after the fix for #35 broke it
- Adds some example code in the README, describing how to use the project without `@markw65/prettier-extension-monkeyc`, or `VSCode`

### 1.1.62

- Update to [@markw65/prettier-plugin-monkeyc@1.0.58](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1058)
  - Fix an indentation issue with interfaces
- Track uninitialized fields in class initializers (Part of fix for #35)
- Fix lookups for MemberExpressions with literal objects (Rest of fix for #35)
- Don't report parameters as missing symbols in interface functions (Fixes #36)

### 1.1.61

- Disable more post-build optimizations to allow apps to verify.
- Add an `allowForbiddenOpts` option to re-enable the optimizations in simulator or device build mode.

### 1.1.60

- Disable the "remove argc" optimization, as it's going to start breaking verification in the app store.

### 1.1.59

- Getv and Putv can directly access local 0 (Fixes #34)

### 1.1.58

- Update to [@markw65/prettier-plugin-monkeyc@1.0.57](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1057)
  - Just updates exported types. No change in functionality
- Properly quote paths in the generated jungle
- Take account of all references from resource files
- Include Null in the types of uninitialized variables in their initialize method

### 1.1.57

- Include ConditionalExpression and LogicalExpression in evaluateFunction
- Fix personality search path (Fixes # 27)
- Use fully qualified names for enum typedefs (Fixes # 28)
- Fix auto-inlining of protected functions (Fixes #29)

### 1.1.56

- Fix regression caused by the fix to #24 (Fixes #26)
- Fix bug in the post build optimizer for system 7 devices, caused by not handling the new argcincsp bytecode

### 1.1.55

- Allow class typedef lookups from static methods
- Fix method lookups on enum values

### 1.1.54

- Fix return types of Dictionary.values() and Dictionary.keys()
- Fix issue with single-copy-prop creating stores that the Garmin compiler can't parse
- Handle percentage strings in resources
- Handle special strings in <param> nodes
- Don't treat '@Dotted.Name' as special in strings and jsonData
- Include ipush2 and ipush3 in pre

### 1.1.53

- Update to [@markw65/prettier-plugin-monkeyc@1.0.56](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1056)
  - Allows excludeAnnotations on typedefs
- Allows arbitrary initializers for enums
- Fix a few nits with the post build optimizer

### 1.1.52

- Add support for System 5 .prg files, including new bytecodes.

### 1.1.51

- Fix a bug where a call with mismatched arguments could be marked as side-effect free, and then removed.
- Don't inline functions with mis-matched arguments, and issue a diagnostic.

### 1.1.50

- Add a diagnostic when an inline function doesn't get removed
- No diagnostics for String + Symbol, or String + Method, or String + Object, or String + Enum (Fixes #9)
- Fix a bug in minimizeLocals (Fixes #15)

### 1.1.49

- Fix a bug in cleanupUnusedVars that could cause the wrong variable to be removed
- Allow variables mixed with literals in jungle files
- Allow Char as operands to relational operators
- Include Null in dictionary return type

### 1.1.48

- Adds a `--char-info-as-array` option to `cft-font-info`. When this option is set, charInfo is an array of arrays, rather than an array of objects, and there is a (single) `charInfoNames` array, giving the names of the elements of the charInfo sub-arrays. This is to save space - the charInfo array only contains the data, rather than (potentially) thousands of copies of the field names.

### 1.1.47

- Adds glyphAscent and glyphDescent to the font info produced by `cft-font-info`
- Adds a `--chars` option to `cft-font-info` to select the chars you want included. This can save time, and greatly reduce the amount of output produced.

### 1.1.46

- No change in functionality, but make @markw65/peggy-optimizer a devDependency so it doesn't get shipped with the package, and update to [@markw65/prettier-plugin-monkeyc@1.0.55](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1055) for the same reason.

### 1.1.45

- Add `extraExcludes` option so that builds can be configured without modifying monkey.jungle

### 1.1.44

- Proper fix for type mismatch errors relating to Rez.Strings under sdk-7.x, with tests. Previous fix introduced diagnostics with sdk-6.x at TypeCheckLevel=Strict

### 1.1.43

- Fix bogus type mismatch errors relating to Rez.Strings.\* under sdk-7.x

### 1.1.42

- Fix a stack overflow caused by the post build array init optimization
- Fix a bug allowing overridden methods to be inlined

### 1.1.41

- Add proper support for tuple types (Sdk-7.x)
- Fix a bug with the signature of the initialize method of resource-generated menus

### 1.1.40

- Update the bytecode optimizer to be compatible with Sdk-7.x

### 1.1.39

- Update to [@markw65/prettier-plugin-monkeyc@1.0.54](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1054)
  - Fixes the parser to understand tuples

- Add basic type analysis for tuples

### 1.1.38

- Fix a bug introduced in 1.1.37 that could lead to duplicate diagnostics, and diagnostics with strange contents.
- Give `{ :foo => null }` the type `{ :foo => Object? }`, so that subsequent assignments to `:foo` aren't reported as type errors.

### 1.1.37

- Update to [@markw65/prettier-plugin-monkeyc@1.0.53](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1053)

- Features
  - Generate diagnostics for unary and binary operators with incorrect arguments
  - Properly handle object-literal types (eg `{ :foo as String, :bar as Number }`).
  - When converting Graphics.ColorValue to a number, format the number as hex.

- Tests
  - Update tests for sdk 6.3.0
  - Add more test coverage for binary operators and their expected types.

- Build
  - Use [@markw65/peggy-optimizer](https://github.com/markw65/peggy/tree/peggy-optimizer/optimizer-plugin) to optimize the jungle and resource parsers
  - Make things work properly with prettier-3.x, but don't actually upgrade yet

- Bug fixes
  - Fix a bug with the result type of A & B when A could be Boolean
  - Always include null for the types of values extracted from `Dictionary`s
  - When inferring the type of a `Dictionary`, don't include values.

### 1.1.36

- Update to [@markw65/prettier-plugin-monkeyc@1.0.52](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1052)
  - Fixes a bug that didn't allow `import` or `using` inside a class declaration.

### 1.1.35

- Infrastructure
  - Optimize the xml parser to speed up compilation/analysis

- Type Checker
  - More accurate tracking of Array and Dictionary types

### 1.1.34

- Optimizations
  - Add a few more peephole optimizations to the post build optimizer
    - `incsp 0;` => `nop`
    - `ipush 0; shlv` => `nop`
    - `ipush 1; shlv` => `dup 0; addv`

- Type checker
  - Add warnings for incorrect assignments to Arrays and ByteArrays
  - Properly type the elements of ByteArrays (always Number)
  - Never warn about casts to `Object?`, even if the source type might not be an `Object?`

### 1.1.33

- Update to [@markw65/prettier-plugin-monkeyc@1.0.51](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1051)
  - Makes it compatible with prettier@3.0.0

- Bug fixes
  - Fix a problem that could incorrectly optimize an array-init

- Optimizations
  - Enable the array-init optimization in a few more cases

### 1.1.32

- Bug fixes
  - Don't optimize `do { BODY } while (false);` to `{ BODY }` if `BODY` contains `break` or `continue`
  - In some circumstances, a comparison between a known `Long` and a known `Char` could be inferred to be false, regardless of the values (eg `42l == '*'` which should be `true`). It would eventually be folded to the correct value, but in some circumstances, an incorrect warning could be issued, or an incorrect optimization could have already been performed.

- Fixes for sdk-6.2.x
  - sdk-6.2.x fixes [this finally bug](https://forums.garmin.com/developer/connect-iq/i/bug-reports/finally-doesn-t-work-as-expected), so that now all the examples work correctly (ie the `finally` block always executes, as expected, no matter how you exit the `try` or `catch` blocks). I've updated the way the control flow graph is built to match this behavior.

  - sdk-6.2.x fixes [this continue in switch issue](https://forums.garmin.com/developer/connect-iq/i/bug-reports/continue-in-a-switch-statement-behaves-surprisingly), by making `continue` in a `switch` continue the loop containing the switch (or its a compile time error if there's no loop). This matches the behavior of C and C++, for example. I've updated the optimizer to interpret `continue` appropriately, depending on the sdk version.

### 1.1.31

- Better error reporting when getApiMapping fails
- Update getApiMapping to handle api.mir from sdk-6.2.0
- Update various tests to work with sdk-6.2.0 (including marking one test as an expected failure)
- Add a test to catch the export-project-using-barrels bug that was fixed in 1.1.30

### 1.1.30

- Bug fixes
  - Fixes an issue where exporting a project that uses barrels could fail.
  - Fixes a type analysis bug that could result in the type checker incorrectly thinking two types were disjoint.

### 1.1.29

- Bug fixes
  - Fixes an issue where a value could incorrectly be inferred to be true-ish when its declared type was known to be an object of class type. This is not of itself incorrect, but some Toybox APIs are declared as returning an Object of a class, but may in fact return null - so we can't treat them as non-null.

- Enhancements
  - various methods used by the extension for completion and hover info have been updated to give more accurate results.

### 1.1.28

- Bug fixes
  - Fixes an issue in the post build optimizer which could cause a pre-definition to be inserted just prior to an `frpush`, which could result in the wrong value of `self` being passed to a call
  - Don't add personality paths to the generated jungle file if the sdk is prior to 4.2.1
  - Fixes a bug in the source-to-source optimizer that could incorrectly infer that an `if` block was never entered when the if's comparison was between a primitive type, and a plain `Object`

- Improved optimizations
  - Constant folding between `Char` and types other than `Number` is now handled (previously such comparisons were just left for Garmin's compiler to handle). This works around a [bug in Garmin's optimizer](https://forums.garmin.com/developer/connect-iq/i/bug-reports/the-optimizer-constant-folds-char-comparisons-incorrectly) by (correctly) resolving the comparisons before Garmin's optimizer can do the wrong thing.

### 1.1.27

- Bug fixes
  - Fixes an incorrect type check warning when an assignment to a local was incompatible with the type of a same-named non-local variable. This only affects the warning; it did not result in incorrect optimizations.

- New features
  - Adds a [standalone script](https://github.com/markw65/monkeyc-optimizer/wiki/Garmin-Font-Analyzer) to analyze .cft (font) files.

### 1.1.26

- Bug fixes
  - fixes an issue in the post build optimizer which could cause pre variables to be inserted too late in a block that could throw (so that if the variable was used in, or after the catch block, it might not have been set).
  - fixes an issue with references in resource files, that could result in some references not being reported to the extension (only affects `Goto References` and `Goto Definition`)
  - fixes some issues converting the system function documentation to markdown (for the Hover, Completion and Signature providers in the extension).

- New features
  - Update to [@markw65/prettier-plugin-monkeyc@1.0.49](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1049) (including [#1.0.48](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1048) and [#1.0.47](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1047))
    - adds support for parsing (but not formatting) .mss files
  - Adds full support for personalities in `.jungle` and `.mss` files, including reading the per-device `personality.mss` files
  - Adds support for `project.typecheck` in `.jungle` files
  - Adds support for `project.optimization` in `.jungle` files

- Tests
  - Adds a new project to test `.mss` files, and references to personalities from `.mc` files

### 1.1.25

- Bug fixes
  - fixes a copy paste error that could cause strange results in the interpreter, possibly leading to incorrect optimizations.

### 1.1.24

- Bug fixes
  - Conversion of unary `-x` to `0 - x` was too restrictive, causing some missed optimization opportunities

- Post Build Optimizations
  - Added a pass equivalent to `Minimize Locals` in the source-to-source optimizer. This pass can see and re-assign all the locals, so it does better than the source-to-source optimizer. In addition, it maintains the variable mapping, so the debugger still sees the original names. As a result, its probably best to disable the `Minimize Locals` pass if the post build optimizer is enabled.
  - Added a pass similar to `Size Based PRE` in the source-to-source optimizer. Currently this only optimizes constants and Symbols, but it has visibility to a lot of things the source-to-source optimizer can't see; so the two passes are complementary. I've added an option in case it causes problems, but it's enabled by default when the post build optimizer is enabled.
  - Added various new optimizations to the interp pass:
    - Handles a few more byte codes
    - Conditional branches that are known to be taken, or known to be not taken are converted to gotos (and the gotos will often be eliminated by re-ordering blocks)
    - Conditional branches that would be known to be taken, or known to be not taken if evaluated at the end of one of their predecessors will be bypassed from that predecessor. Amongst other things, this converts for and while loops, that can be proven to iterate at least once, into do-while loops.
  - Improved the emitter's algorithm for ordering blocks to avoid some more gotos

### 1.1.23

No functional change, just fixes a typo that broke the typescript exports.

### 1.1.22

- Bug fixes
  - [Fixes a bug in Single Use Copy Prop](https://github.com/markw65/prettier-extension-monkeyc/issues/8)

- Post Build Optimizations
  - Updates the array-init optimizations to include `ByteArray`s
  - Integrate the array-init optimization with the new interp pass, so that changes made by interp don't interfere with array-init
  - Handle more bytecodes in interp
  - If an array is initialized to its default value, drop the initializers
  - Add an option to [remove argc bytecodes](https://github.com/markw65/monkeyc-optimizer/wiki/Post-Build-Optimizer#remove-argc)

### 1.1.21

- Bug fixes
  - fixed a bug that could cause dead-store elimination to delete stores that might be used if an exception was thrown. eg `try { x=1; foo(); x=2; } catch (ex) { System.println(x); x=3; }` could delete the first store to `x`, breaking the println if `foo` actually throws.

- Source to Source Optimizations
  - convert `++` and `--` to `+= 1` and `-= 1`. Garmin's compiler generates exactly the same code for both, but when the `1` is written explicitly, its available for `sizeBasedPRE` to optimize.
  - convert `-x` to `0 - x`. Again, Garmin's compiler generates exactly the same code, but being explicit makes the `0` available to `sizeBasedPRE`.
  - rewrite some optimizations so that `-x` and `0-x` are treated identically. eg `(0-x) + y` => `y - x` (for suitably typed `x` and `y`).
  - optimize `-1 - x` to `~x` (for suitably typed x), saving 5 bytes (or 2 if pre was going to replace the -1 with a local)

- Post Build Optimizations
  - Keep better track of exceptional edges in dce, allowing it to be more aggressive.
  - Add a (very simple) bytecode interpreter which keeps track of the values in locals, and on the stack. This allows us to opportunistically replace constants (typically 5+ bytes) with a 2 byte load from a register, or from a stack location. This (together with dce) will form the infrastructure for a future minimize-locals pass.
  - when replacing constants with locals/stack accesses, look for uses of `~`. Eg if the value `2` is in the local `x`, and we need to produce the value `-3`, we can use `~x` (costing 3 bytes, instead of 5).

### 1.1.20

- Bug fixes
  - Fix a bug that could cause the optimizer to incorrectly substitute one local for another.

- Optimizations
  - Improve dce in the post build optimizer a little, by computing which locals are live out of each block.

### 1.1.19

- Bug fixes
  - Fix "Minimize Modules" in background/glance scopes
    - due to a [bug in the monkeyc compiler](https://forums.garmin.com/developer/connect-iq/i/bug-reports/import-rez-or-using-rez-breaks-background-resources), adding "using Rez;" when a resource may be loaded by a background or glance app causes it to crash. This release won't import Rez into anything marked :background or :glance. This fixes [prettier-extension-monkeyc#7](https://github.com/markw65/prettier-extension-monkeyc/issues/7)
  - Update background and glance offsets in the program header. I had assumed these offsets were obtained from the symbols, which already get updated, but it turns out they're stored as offsets in the header. This didn't break anything, but it did mean that the background and glance code sizes were unchanged, even though the post build optimizer had in fact made them smaller.

- Optimizations
  - better optimization for arrays whose elements are all initialized to the same value (eg `[42, 42, 42, 42]`)
  - more efficient tests for symbols in case statements (ie `case: :foo`)
  - parallelize the post build optimizer when exporting a project

### 1.1.18

- add missing `worker-thread.cjs` and `worker-pool.cjs` files to the package.

### 1.1.17 (this package is missing two files)

- Project infrastructure
  - Use worker threads to speed up exporting a .iq file. With an 8 core (16 with hyperthreading) system, my project goes from taking 28 seconds to generate the optimized source to less than 10. It still takes garmin's compiler nearly 3 minutes to compile though.

- Bug fixes
  - When running the post build optimizer, the `*-settings.json` and `*-fit_contributions.json` need to be generated too.

### 1.1.16

- Project infrastructure
  - Update to [@markw65/prettier-plugin-monkeyc@1.0.46](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1046)
    - no functional change.
  - switch from webpack to esbuild, for faster builds, and better packaging.
  - mark the package as `commonjs` so that prettier-extension-monkeyc can set `moduleResolution: nodenext`

- Optimizations
  - Make local dce smarter
    - all locals are dead at function exits
  - Make block sharing smarter
    - allow partial blocks to be merged
    - better heuristics for when its advantageous to merge small blocks
  - Better control flow optimizations
    - Merge "linear" blocks, where the first has a single successor, and the second has a single predecessor
    - Avoid `goto` when the target is fewer than 3 bytes
  - Optimize array initialization by using a loop
  - Identify arrays that are unused, and make it possible for dce to clean up their initializers.

### 1.1.15

- Post build optimizer improvements
  - Simplify LogicalExpressions. This generally saves 3 bytes per `&&` or `||`, and also makes them faster
  - Adds a simple code sharing pass. If multiple code paths converge to the same point (or leave the function via return) and they end with the same sequence of bytecode, they're merged into one.
  - Flips branch-true to branch-false or vice versa if the fall through block has multiple predecessors, and the target block has just one. This often leads to better control flow, reducing the number of "goto" bytecodes required.

- Source to Source Optimizer improvements
  - Adds an `Iterate Optimizer` option that causes the optimizer to keep re-running until it finds nothing to remove. Defaults to false.

### 1.1.14

- Fixes a bug that could crash the optimizer if it tried to inline a function in a non-local variable's initializer.
- Adds a post build optimizer. This step takes the built .prg file, and optimizes the bytecode. Currently the optimizations are:
  - Remove unreachable code
  - simplify control flow by removing branches to branches
  - Remove empty "finally" handlers (every try/catch gets an empty finally handler)
  - Remove stores to dead locals
  - Remove side-effect free code that produces an unused result
  - Optimize shift left by constant to multiply, since the bytecode is smaller (this seems to be a bug in the garmin tools; they consider shift left and shift right to have an 8-bit argument, but its always zero, and the simulator and devices treat it as a one byte shift instruction, followed by a one byte nop).

### 1.1.13

- Adds a new [Minimize Modules](https://github.com/markw65/monkeyc-optimizer/wiki/Optimizing-module-imports#minimize-modules) pass, which attempts to ensure that every module referenced by the program is imported.

### 1.1.12

- Update to [@markw65/prettier-plugin-monkeyc@1.0.45](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1045)
  - fixes some bugs that could cause comments to go missing, resulting in an internal error from the formatter
- Streamline some of the data structures used for `Minimize Locals` and `Single Copy Prop` to reduce memory use, and speed things up a little.
- Fix a bug that could cause incorrect copy propagation in loops
- Add support for update assignments in copy propagation (so that `var x = a; x += b; return x` goes to `return a + b`)

### 1.1.11

- Update to [@markw65/prettier-plugin-monkeyc@1.0.44](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1044)
  - Fixes a parser bug relating to Methods returning Void, and a printer bug relating to nested Method declarations.

- Bug fixes
  - Fixes an odd bug that could remove assignments to a global with the same name as an unused local, if the local was declared part way through a block, and the global was used before the declaration of the local.
  - Fix some asserts related to complex member expressions that could fire in unusual circumstances
- New features
  - Constant fold instanceof expressions
  - Add more Toybox functions to sysCallInfo, so the optimizer knows they have no side effects
  - Remove top level, side-effect free expressions
  - Propagate any :typecheck annotations from inlined functions to their callers
  - Fix some issues keeping track of function calls used as arguments to inlined functions, that could result in bogus diagnostics.
  - Implement [Single Use Copy Propagation](https://github.com/markw65/monkeyc-optimizer/wiki/Local-variable-elimination#single-use-copy-propagation)

### 1.1.10

- Bug fixes
  - Fix a bug that could cause inlined code to not get fully optimized
  - Fix costs for pre of Long and Double constants, so that values that are used twice (rather than 3 times) will be subject to pre
  - Fix some issues tracking the contents of Objects. In some circumstances, if two objects could be aliased, an assignment to a field of one of them might not be recognized as affecting the other.
  - Don't warn about inlining failing if constant folding succeeds.
  - In the vscode extension, in some cases `Go to Definition` worked for a resource (eg a Menu), but then `Go to References` said there were none. This was caused by incorrect source location in the (fake) resource code.

### 1.1.9

- Update to [@markw65/prettier-plugin-monkeyc@1.0.43](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1043)

- Bug fixes
  - fix an interaction between inlining and removing unused local vars that could cause unlimited recursion leading to stack overflow

- New optimizations
  - Adds a `minimizeLocals` pass which runs after `sizeBasedPRE` and attempts to re-use local variables in order to reduce the total number, and hence reduce the stack size.

### 1.1.8

- Bug fixes
  - After making a non-modifying change to a variable, update the types of all equivalent variables. eg in `var x = y; if (y != null) { whatever }` we know that x is not null in `whatever`, even though we didn't explicitly test it.
  - Fix an issue with `import` and `using`. If an import happened after the definition of an inline function, inlined copies of the function might incorrectly use those imports resulting in finding the wrong symbols. This was rare - most imports happen at the top of the file, and generally an import will simply make something work that would have failed, rather than changing the behavior of something that already works. But I added a test case that exhibits the problem.

- New features
  - Add support for completion style lookups - find all the names available in the current context that fuzzy match a given string
  - Add helpers to read the function documentation from api.debug.xml
  - Add an option to visitReferences to only find a specific definition, rather than all definitions for that name in the current scope.

### 1.1.7

- Bug fixes
  - Fix a problem with inlining that could inadvertently make locals from the callee function appear to belong to the callee's class or module. This could sometimes block optimizations, and also cause confusion for the type checker.

### 1.1.6

- Bug fixes
  - Fix an issue in restrictByEquality when restricting a union including an Enum, to a specific value of the enum.
  - Fix the display of Method types to match the syntax used in MonkeyC.
  - Infer the type of `method(:symbol)` by looking up symbol.

### 1.1.5

- Bug fixes
  - Always evaluate a constant's initializer to determine its type
  - Fix a bug refining the object type based on the properties it accesses that could lose the type of the object.

### 1.1.4

- Optimizations
  - Minor tweaks to dead store elimination
  - Better type resolution for untyped code

- Enhancements
  - Retain the type map in the analysis pass, so that it can be used to improve
    the results in visitReferences

- Bug fixes
  - When multiple diagnostics were reported for a single location, all but the last was lost
  - Sometimes when evaluating MemberExpressions type-flow would give up too easily, resulting
    in unknown types for the object, which then resulted in unexpected error messages from
    the type checker, often involving seemingly unrelated classes.
  - Inlining history was sometimes lost when further optimizations were performed.

- Code cleanup
  - refactor some of the type code for better type safety
  - turn on the eslint rule eqeqeq and fix all the issues

### 1.1.3

- Tweaks and fixes
  - Update to [@markw65/prettier-plugin-monkeyc@1.0.42](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1042)
  - Fixed an issue that cause inlining in return context to be too conservative
  - Update inliner to keep a stack of locations, so that error messages can show exactly where an error occurred, even in the presence of inlining.
  - Update diagnostic api to optionally include a uri to more detailing information.

- Type Analysis
  - Track type info through branch conditions, so that in `if (x != null) { A } else { B }`, the type checker knows that x is not null in A, and it is null in B.
  - Added checkers for return types, call arguments, assignments and variable declarations.
  - Automatically infer Array and Dictionary types
  - Track equivalencies, and use them for various optimizations.
  - Add support for "strong" and "weak" type checking.
  - Add type analysis to getProgramAnalysis.

- Optimizations
  - Eliminate self-assignments (eg `x = x;`, but also `x = a; y = a; ... y = x;`).
  - Eliminate dead stores.
  - Replace more expensive accesses by less expensive ones.
  - Delete empty else blocks.
  - Delete if statements with empty body and no else.

### 1.1.2

- Fix a couple of edge cases when constant folding == and !=
- Optimize `<boolean> && false`, and `<boolean> || true`, when `<boolean>` has no side effects
- Better optimization of inlined function bodies
- Analyze constants with casts to help with constant propagation
- Ignore widening casts (eg a cast that is given a `Number` and converts it to `Number or String`)
- More accurate deletion of unused constants. Sometimes a constant that was unused after the optimization phase ended, was still considered used because of references that were eventually deleted.

### 1.1.1

- Fix the package spec to include the new .d.ts files

### 1.1.0

- Implements a type analyzer, to enable better optimizations
  - adds options `trustDeclaredTypes` and `propagateTypes`. See https://github.com/markw65/monkeyc-optimizer/wiki/Type-and-Dataflow-analysis

- Improved optimizations
  - SizeBasedPRE now has finer granularity, making it generally find more opportunities
  - Lots of improvements to binary operators, and folding. Subject to suitable type checks,
    - `(x + K1) + K2` => `x + (K1 + K2)`
    - `(x + K1) + (y + K2)` => `(x + y) + (K1 + K2)`
    - `(x + K1) + y` => `(x + y) + K1`, so that `((x + K1) + y) + K2` => `(x + y) + (K1 + K2)`
    - `(x + -y)` and `(-y + x)` => `x - y`
    - `x + 0` => `x`
    - `x * 0` => `0`
  - Various boolean optimizations:
    - `!x ? y : z` => `x ? z : y`
    - `x ? true : false` => `x`
    - `x ? false : true` => `!x`
    - `x && true` => `x`, `y || false` => `y`
  - constant propagation
    - `var x = 42; ...; foo(x)` => `...; foo(42)`

- Bug fixes
  - Fixes a bug that could ignore side effects from Method.invoke
  - Fixes a crash in the inliner, when trying to inline a function with multiple returns

### 1.0.45

- Update to [@markw65/prettier-plugin-monkeyc@1.0.41](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1041)
  - Fixes a few parser edge cases

- Bug fixes
  - Fix a bug constant folding == and !=
  - Make sure to include all languages, even for devices that don't support them, because they're still supported in settings. Do this in a way that avoids creating warnings.
  - Look at all build dependencies when deciding whether to regenerate the optimized files.
  - Don't produce errors when "-" is used as the first character of an id in a resource file (although in most cases, this is not a good idea, and will fail at compile time)

- Improvements
  - Better typing for resources
  - Refactor PRE
  - Improve accuracy of whether or not a function can modify a particular global (resulting in better PRE)

### 1.0.44

- Update to [@markw65/prettier-plugin-monkeyc@1.0.40](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1040)
  - Fixes location ranges associated with parenthesized expressions
  - Fixes parsing of Lang.Char literals

- Add more parsing of expressions embedded in resource files. This should now be complete, in that the analysis pass should see every symbol definition and reference from anywhere in the project.
- Generalize constant folding to (nearly) all supported types. We don't fold additions between Float or Double and String, because the exact behavior is [buggy and unpredictable](https://forums.garmin.com/developer/connect-iq/i/bug-reports/sdk-4-1-7-constant-folds-floats-strings-incorrectly)

### 1.0.43

- Update to [@markw65/prettier-plugin-monkeyc@1.0.39](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1039)
  - Fixes issues parsing/printing/optimizing NaN

- Fix issues with windows paths introduced in 1.0.42
- Add Symbols (`:name`) to the list of things the inliner knows are constants
- Propagate `:typecheck(false)` to the caller when inlining
- Fix an issue with bogus undefined symbols being reported against manifest.xml in some projects that use barrels.

### 1.0.42

- Update to [@markw65/prettier-plugin-monkeyc@1.0.38](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1038)
  - faster parsing
  - supports parsing the attributes in api.mir, including sdk version etc.

- Performance
  - Using the updated prettier-plugin-monkeyc halves the time spent in the parser
  - There was some pathological behavior in the jungle processing. For most projects, it was quite fast (under 1s), but the worst project I found took nearly 5 minutes. I fixed a lot of redundant processing, which dropped most projects to under 500ms, with a worst case of 20s.
  - I had some caching code to prevent reading the same resource file multiple times, but the cache didn't work properly because an async function ran in between the test of the cache, and the fill of the cache; which meant that lots of threads could test the cache and decide it needed to be filled. Fixed by caching Promises, rather than the promise results. Dropped the worst case 20s down to under 500ms, and the average down below 100ms.
  - improved incremental builds (which helps with prettier-extension-monkeyc's live analysis)

- New features
  - Resource files, and manifest.xml generate definitions and references so that prettier-extension-monkeyc can provide Goto Ref/Def between monkeyc, resource, and manifest files.

### 1.0.41

- Bug fixes
  - The fix to avoid visiting definitions from visitReferences was incomplete

### 1.0.40

- Improvements
  - Upgrade to [@markw65/prettier-plugin-monkeyc@1.0.37](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1037).
  - Report locations of errors in manifest.xml (rather than just reporting an error somewhere in the file)
  - Minor improvements to Goto References etc
  - Keep a cache of parsed resource files, and update errors/warnings relating to resources as you type, rather than when the resource file is saved.
  - Add diagnostics for known issues in sdk-4.1.6
  - Add diagnostics for changes in behavior between compiler1 and compiler2
  - Fix lookups to be aware of compiler1 vs compiler2. Add an option to always use compiler1 rules, or always use compiler2 rules.
  - Fix lookups in static methods, under a new option that defaults to true.

- Testing
  - Fix pragma checker to sort the diagnostics properly
  - Allow specifying which test to run on the command line
  - Update all tests to work with 4.1.6 and 4.1.7

- Bug fixes
  - Fix optimization of `and` and `or` (alternate names for `&&` and `||`)
  - Fix a bug that could sometimes prevent the `has` optimization from kicking in.

### 1.0.39

- Improvements
  - Upgrade to [@markw65/prettier-plugin-monkeyc@1.0.36](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1036).
  - Upgrade all other npm dependencies to the latest versions, and fix a few issues that showed up as a result.
  - Report missing symbols after optimization, rather than before. Results in fewer false negatives. eg Given `if (foo has :bar) { return foo.bar; }`, where the compiler knows that foo.bar doesn't exist, the whole thing will be optimized away, rather than generate a diagnostic that foo.bar doesn't exist.
  - Stop reporting `X has :Y` as a missing symbol, even when we know that X does not have Y.
  - Implement our own xml parser. This was prompted by wanting to tag the parsed xml with source locations.
  - Since we were already parsing all the resource files to look for `<build>` instructions, additionally identify all the symbols that will get generated. This allows us to detect references to undefined resources, and also makes `Goto Definition` just work for things like `Rez.Strings.foo`.

- Optimizations
  - Optimize has expressions that are guaranteed to be false.

- Bugs
  - Fix an issue with launchSimulator, which caused it to sometimes not bring the simulator window into focus when it should have done.
  - Fix an issue that caused simulateProgram to fail on windows.
  - Fix a bug looking up self when not part of a member-expression (this didn't happen until I added optimizations for "has" expressions, in this release)
  - Add barrel sources to project analysis. This didn't affect optimization, which already included the sources, but did affect `Goto Definition` etc in the vscode extension, and caused lots of diagnostics about missing symbols.
  - ciq-3.2.0 and later devices don't declare "widget" as a supported type, but the compiler does allow you to compile widget projects for them anyway. Fix that when determining the allowable devices in the manifest.
  - Don't drop the `x` in `var x = new X();` even if `x` isn't used, because the monkeyc compiler doesn't generate any code for a bare `new X();`.

- Tests
  - Better error reporting in the driver script.
  - Handle relative jungle paths correctly.
  - Add more tests for strange monkeyc behavior, pre and post compiler2
  - Better identification of compilers that support compiler2

### 1.0.38

- Allow inlining the argument to an if-statement, with the same constraints as inlining in assignment context
- Expand `assignment`, `declaration` and `if` contexts to include (recursively) the left operand of any binary operator, the operand of any unary operator, the `test` operand of any conditional operator or the `object` of a member-expression. So now it will inline `inlinableFunction` in:
  - `var x = !((inlinableFunction() + 4) == 42 ? foo() : bar());`

### 1.0.37

- Update the testing framework to launch the simulator before each test run, rather than start it once at the beginning. This is because the latest beta crashes after successfully completing.
- Update launchSimulator to check if the simulator is already running. This avoids lots of screen switching when the simulator is running on a separate desktop.
- Add optimizerVersion and extensionVersion to build-info.json.

### 1.0.36

- Update to [@markw65/prettier-plugin-monkeyc@1.0.35](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1035).
  - Fixes [prettier-plugin-monkeyc#1](https://github.com/markw65/prettier-plugin-monkeyc/issues/1)
  - Fixes [monkeyc-optimizer#1](https://github.com/markw65/monkeyc-optimizer/issues/1)

### 1.0.35

- Testing
  - Add a new open source project
  - Fixup tests to work with compiler2beta2

- Bug fixes
  - Fixed a bug that caused the optimizer to fail if a top level variable declared in a case statement had an initializer with side effects. This didn't produce incorrect results, the optimizer simply bailed out with an obscure error, and refused to optimize the project.

### 1.0.34

- Bug fixes
  - Fix parser to allow white space to separate attributes, in addition to comma
  - Fix optimizer to respect prettier options when formatting the optimized code

- Testing
  - rewrite test harness in typescript
  - fix up tests to work with compiler2 again, and also with compiler2 at -O0

### 1.0.33

- New features
  - Tagging a function with (:keep) will prevent the optimizer from removing it, even if it appears to be unused.

- Bug fixes
  - Fix PRE to not merge values with different types. ie Number, Long, Float and Double literals should all be treated separately, even when the compare the same.

### 1.0.32

- Bug fixes
  - Fixup the tests to run unoptimized again, and add running unoptimized to the standard test run
  - Fix PRE to not merge Numbers and Floats (ie 1 is not the same thing as 1.0), and add a test

### 1.0.31

- Bug fixes
  - Use withLocDeep on inline results
  - Better tracking of state.inType
  - Fix typo setting up the ProgramState
  - Fix a glitch with the scope of for-statement variable declarations
  - Fix some edge cases with pre
  - Remove a check that crippled pre for literals
    - I had forgotten to remove some code that I added to debug a problem

- Code cleanup
  - Move all the global types to optimizer-types.ts, and explicitly import them
  - Be more consistent about when assignment/update lhs is traversed
  - Rework exposed flag
    - Now it only holds the names of symbols (ie `:name`)
    - There's a separate list of variables that shouldn't be removed
    - There's a separate list of functions that shouldn't be removed
  - Update to [@markw65/prettier-plugin-monkeyc@1.0.33](https://github.com/markw65/prettier-plugin-monkeyc/blob/main/CHANGELOG.md#1033)
  - Update for BigInt literals, and cleanup folding code

- New features
  - Support `obj[:key]` as alternate for obj.key in lookup
    - `Find References`, and `Rename` will recognize these references now.
  - Add an unused variable cleanup pass
    - This will delete variables that are completely unreferenced.

- Analysis/Optimization
  - Collect info about what each function may modify and call
  - Better analysis of inline function bodies
  - Update the StateNodeDecls when renaming locals

### 1.0.30

- Less greedy approach to finding candidate sets
  - slightly better size reduction when globals maybe modified
- Fix the control flow after the test of a while loop
  - one of the edges was in the wrong place, leading to suboptimal solutions in some cases

Bug Fixes

- Fix a bug that could lead to the optimizer never completing
- Fix a bug that prevented inlining functions that ended in a BlockStatement
- Fix a bug that could cause nested inlined functions inlined in declarations to not be removed

### 1.0.29

- Update to `@markw65/prettier-plugin-monkeyc@1.0.32`
  - Fixes a parser issue where `x as Type ? a : b` would be parsed as `(x as Type?) a : b` which would then be reported as a syntax error.

- Bug fixes
  - Fix a bug causing literal nodes to be shared. This was harmless prior to the implementation of the PRE pass

- Code cleanup
  - Add `isStatement` and `isExpression` helpers

- New features
  - Add constant folding for relational and logical operators
  - Allow assignment-scope inlining in variable initializers
  - Better cleanup of unused expressions
  - Add a size based PRE pass. Currently limited to non-local variables, and literals

- Testing
  - Ignore case of typeCheckLevel option
  - Actually run the rest of the expected-to-crash tests
  - Better error messages from pragma checker
  - Better regex for filtering projects

### 1.0.28

- Bug fixes
  - In some circumstances, while inlining, a parameter could be substituted, and then reprocessed. During reprocessing, it would attempt to lookup the replacement symbol, and if that was a local from the calling function it would fail (since an inline function never has access to the caller's locals). Prevent the reprocessing step from happening.

### 1.0.27

- Bug fixes
  - Update to `@markw65/prettier-plugin-monkeyc@1.0.29` to fix certain obscure comment related bugs
  - When replacing a node (especially when inlining), delete any comments contained in the old node.

### 1.0.26

- Bug fixes
  - Use `self.` rather than `ClassName.` to qualify names that would otherwise collide with locals, since that works with both public and private variables
  - Fix a bug that caused the inliner to fail to qualify certain names, even if there was a collision with an existing local variables
  - Fix some name lookup issues relating to whether the lookup is done as a type or a value.

### 1.0.25

- Bug fix
  - estree-types was missing the returnType on FunctionDeclaration. Update to latest prettier-plugin, and fix ast.ts.

### 1.0.24

- Bug fix
  - The new ast.ts didn't pick up child elements that could be either a string or a node. This resulted in it missing the name in TypeSpecPart.

### 1.0.23

- Bug Fixes
  - Don't treat parameters to Method types as undeclared variables
    - eg `var x as (Method(a as Number, b as Number) as Void)` should not report that `a` and `b` are undeclared

- Tests
  - Various new tests for module/class/local resolution of symbols
  - Make tests fail by default if the optimizer reports any undefined symbols, and add `@expects` or `checkInvalidSymbols=WARNING` as needed to prevent test failures.

### 1.0.22

- Improvements
  - Major rewrite of the symbol lookup mechanism, to match monkeyc as closely as possible
    - Fix callee lookup to skip local variables
    - Fix class lookup to first check all the super classes, then to check the context of each super class
    - Fix module lookup to check both the module, and the context of the module
    - Inject class and module names into themselves. So that Graphics.Graphics.COLOR_RED works.

  - Add live diagnostics for missing symbols

- Bug fixes
  - Recognize the the variable in a catch clause is a declaration

- Breaking change
  - By popular demand, reversed the sense of `inline*foo`, so now it inlines when foo is _not_ declared as an excludeAnnotation

### 1.0.21

- Bug fixes
  - Parameters from the calling function should be treated just line locals when inlining
  - Upgrade to `@markw65/prettier-plugin-monkeyc@1.0.24`
    - fixes crash with comments following an attribute: `(:foo) /* comment */ function foo() {}`
  - Fix issues with recursive inlining

### 1.0.20

- Bug fixes
  - Fix a bug marking unknown callees
  - Fix a bug in test.js that didn't notice when tests failed, and fix a failing test

- Optimizer enhancements
  - Re-run the main optimization step, to properly account for functions that are unused after optimization
  - Call the optimizer on 'unused' nodes before returning them

- Code cleanup
  - Called function cleanup

### 1.0.19

- Upgrade to `@markw65/prettier-plugin-monkeyc@1.0.22`
  - fixes some minor typing issues for mctree
  - special handling for certain parenthesized expressions.

- Optimizer
  - Handle more unused expressions, add tests, and prettify the OptimizerTests project
  - Allow statement-style inlining in assignment and return contexts
  - Add diagnostics for failure to inline

- Tests
  - More tweaks to pragma-checker
  - Add launch and task configs for building/running tests

- Code cleanup
  - Properly type the results of JSON.parse
  - Switch over to using ParenthesizedExpression for formatAst (depends on `@markw65/prettier-plugin-monkeyc@1.0.22`)

### 1.0.18

- Bug Fixes
  - The new inliner was too aggressive at constant propagating literal parameters to their point of use.

### 1.0.17

- New Features
  - Extend the inliner to support more complex functions when called in a void context
  - Cleanup unused expressions. `0;x;foo.bar;a+b` will all now be optimized away.

- Testing
  - Rewrite the @match pragma implementation to have access to the next Node in the ast, rather than just the text of the remainder of the line.
  - Add tests for the statement inliner, and the unused expression cleanup code.

- Bug Fixes
  - Fix a bug affecting lookup of types, which could cause definitions, references and links to the api docs to be missed in the vscode extension

### 1.0.16

- Bug fixes
  - Fix off-by-one in removeNodeComments
  - Fix lookup to consistently lookup types or values.
  - Fix lookup of superclass names

- New Features
  - Add a simple inliner
  - Add support for conditional inlining based on excludeAnnotations

- Testing
  - Add support for @match pragmas to check the optimization results
  - Add a test project, with some inlining tests

### 1.0.15

- Bug fixes
  - Inject the superclass name into the classes namespace
  - Separate type vs value lookup, and use the correct one based on context.

### 1.0.14

- Bug fixes
  - When reading a barrel project with no products, add all products by default
  - Only set language specific paths for languages that are supported by the device
  - Remove comments that are completely contained within removed nodes

- Code cleanup
  - Upgrade to `@markw65/prettier-plugin-monkeyc@1.0.21` for some typescript fixes
  - npm upgrade to pickup ts 4.7.2
  - Add types to package exports for ts 4.7.2
  - Better handling of program-logic errors

### 1.0.13

- Improvements
  - Add displayName to deviceInfo (for getTargetDevices in prettier-extension-monkeyc)
  - Throw a better error when we fail to read a jungle file
  - Don't try to optimize barrel projects

- Code cleanup
  - Update to `@markw65/prettier-plugin-monkeyc@1.0.20` for mctree fixes
  - Enable typescript strict checks
  - Turn off synthetic default imports, and fix issues
  - Better manifest typing

- Tests
  - Add date/time to test logging

### 1.0.12

- Fix connectiq and vscode paths on linux, and better error reporting when they're missing

### 1.0.11

- Improvements
  - Add option to run tests (for projects that have them)
  - Add getProjectAnalysis api, to support various language features in `@markw65/prettier-extension-monkeyc`

- Bug fixes
  - Fix lookup of self/me

- Code cleanup
  - More typing. Check that build options match previous ones before re-using the optimized files
  - Move everything over to typescript
    - The project was becoming hard to maintain due to too much ad-hoc dynamic typing. This should allow easier/safer refactors and code cleanup.
  - Refactoring to make analysis available in prettier-extension-monkeyc
  - Generate .d.ts, and drop unneeded paths/resolve.alias
  - Pull in a typed version of `@markw65/prettier-plugin-monkeyc`

### 1.0.10

- Add --execute option to test.js to run the projects after building them
- Add support for optimizing barrels
- Add some typing via jsdoc, and turn on ts validation in vscode
- Bump to `@markw65/prettier-plugin-monkeyc:1.0.16` so ts recognizes its exports
- Add [garmin/connectiq-apps](https://github.com/garmin/connectiq-apps) and fix some minor issues it revealed

### 1.0.9

- Only generate the parts of the jungle we're going to use
- Also publish sdk-util.cjs
- Bump to `@markw65/prettier-plugin-monkeyc:1.0.15`
  - Fixes a bug that dropped attributes on modules
- LiteralIntegerRe should be case insensitive
- Proper fix for promiseAll
- Auto-include barrels.jungle when its present

### 1.0.8

- Improvements
  - Update to `@markw65/prettier-plugin-monkeyc:1.0.14`
  - Parse and respect \<build\> instructions in resource files
  - Add minimal barrel support
  - Better checking for whether the optimized source is up to date
  - Rename locals which would be marked re-declaring

- Bug Fixes
  - Generate the default jungle dynamically, since sdk/bin/default.jungle is generated lazily, and may not exist in newly installed sdks, or may be out of date after device installations.
  - Fix a bug generating language settings in optimized jungle
  - Fix a bug introduced by pick-one: don't modify a shared array
  - Don't allow src paths to navigate out of the optimized directory
  - Fix some windows paths issues

- Tests
  - More parallelism while fetching remote projects for testing
  - Add option to build the original project, rather than the optimized one
  - Add support for overriding build options on a per project basis
  - Add an option so we only 'fix' the manifest when running remote projects
  - Check the manifest's application id, and throw in a valid one if necessary
  - Allow project specific overrides for the generated monkey.jungle files, and use it to fix some projects
  - Add patches for some broken projects

### 1.0.7

More fixes found via open source projects.

- Fix parsing of quoted strings in jungle files
- Better error messages from the test framework
- Lazier handling of variables in jungle files
- Fix handling of negative enums that get completely removed
- Fix a bug analyzing empty classes
- Fix a typo that could result in consts being incorrectly eliminated
- Fix an edge case handling local jungle variables
- More test options, and add filters for some of the remote projects
- Try to clean up broken jungles and manifests
- Fix handling of unnamed callees
- Drop unrecognized devices
- Add support for a 'pick-one' device to aid testing
- Add a flag to remote projects to prevent trying to build them (some projects are broken to start with)

### 1.0.6

- Bump to version 1.0.12 of `@markw65/prettier-plugin-monkeyc` to fix multiple parser bugs
- Add lots of open source projects as tests. For now, just verify that optimizing the sources succeeds, not that the generated source is actually correct.

### 1.0.5

- Bump to version 1.0.11 of `@markw65/prettier-plugin-monkeyc` to fix an ObjectLiteral parsing issue.

### 1.0.4

- Fix a bug resulting in a failure to fully optimize constants initialized by constant conditional expressions
- Make the generated .cjs files work better with es modules (vscode doesn't work with es modules, so prettier-extension-monkeyc doesn't care - but for other projects importing this package it improves the behavior)
- Generate separate debug/release jungle files.

### 1.0.3

- Split the build into release and debug, so we can exclude code based on (:release) and (:debug)
- Optimize away `if (constant)`, `while (false)` and `constant ? E1 : E2`. Convert `do BODY while(false)` to `BODY`

#### 1.0.2

- Better error reporting when something goes wrong internally
- Fix an order dependency when processing imports. Previously, if the import statement was seen before the module being imported, we would fail to properly handle the import.

#### 1.0.1

- Make a better attempt to fix all the negative constants in api.mir
- Make export explicitly do a release build by default.

#### 1.0.0

Initial release
