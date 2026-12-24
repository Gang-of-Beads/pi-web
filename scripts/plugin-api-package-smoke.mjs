import { cp, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const publicApiDeclarationPaths = [
  "core.d.ts",
  "transcript.d.ts",
  "ui/pickers.d.ts",
  "ui/transcript.d.ts",
  "ui/composer.d.ts",
  "ui/sessions.d.ts",
  "ui/settings.d.ts",
  "ui/tokens.css.d.ts",
  "plugin-api.d.ts",
  "server-plugin-api.d.ts",
  "shared/activeAgentProfile.d.ts",
  "shared/apiTypes.d.ts",
  "shared/capabilities.d.ts",
  "shared/declaredSessionStates.d.ts",
  "shared/interactiveCard.d.ts",
  "shared/machineStatus.d.ts",
  "shared/piWebStatusParsing.d.ts",
  "shared/pluginApiTypes.d.ts",
  "shared/requestTiming.d.ts",
  "shared/serviceRestart.d.ts",
  "shared/thinkingLevels.d.ts",
];
// Every declaration is resolved through `exports` into `dist/`; the two root shims that used to
// sit beside it are gone from the package (cc5394e), so the set is the public paths and nothing else.
const expectedPackageDeclarationPaths = publicApiDeclarationPaths.map((path) => `dist/${path}`).sort();
/** The declarations the workspace-provider example builds against; it uses the panel toolbar, which 2.x hosts draw. */
const workspaceProviderExamplePiWebRange = "^2.202610.5";
const pluginConsumerCompilerModes = [
  {
    name: "NodeNext",
    options: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    },
  },
  {
    name: "Bundler",
    options: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  },
];

export async function smokeInstalledPluginApi({ packageRoot, fixtureRoot, repoRoot }) {
  await assertPublicApiBaseline(packageRoot, repoRoot);
  await assertInstalledDeclarationArtifacts(packageRoot);
  for (const asset of ["core.js", "ui/pickers.js", "ui/transcript.js", "ui/composer.js", "ui/sessions.js", "ui/settings.js", "ui/tokens.css"]) {
    if (!(await readFile(join(packageRoot, "dist", asset))).length) throw new Error(`Empty installed browser entry: ${asset}`);
  }
  await assertExampleCompatibilityFloor(packageRoot);

  const consumerRoot = join(fixtureRoot, "plugin-api-consumers");
  await cp(join(repoRoot, "test-fixtures", "plugin-api-consumers"), consumerRoot, { recursive: true });
  await cp(join(packageRoot, "examples", "workspace-provider-plugin"), join(consumerRoot, "dual-entry"), { recursive: true });
  await Promise.all([
    mkdir(join(consumerRoot, "node_modules", "@gang-of-beads"), { recursive: true }),
    mkdir(join(consumerRoot, "node_modules", "@types"), { recursive: true }),
    writeFile(join(consumerRoot, "package.json"), '{"private":true,"type":"module"}\n', "utf8"),
  ]);
  await Promise.all([
    symlink(packageRoot, join(consumerRoot, "node_modules", "@gang-of-beads", "pi-web"), "dir"),
    symlink(join(repoRoot, "node_modules", "@types", "node"), join(consumerRoot, "node_modules", "@types", "node"), "dir"),
  ]);

  const browserPath = join(consumerRoot, "browser.ts");
  const serverPath = join(consumerRoot, "server.ts");
  const dualEntryPaths = [
    join(consumerRoot, "dual-entry", "src", "browser", "index.ts"),
    join(consumerRoot, "dual-entry", "src", "server.ts"),
  ];

  for (const mode of pluginConsumerCompilerModes) {
    assertPublicApiResolution(browserPath, mode.options, packageRoot);
    assertStrictPluginConsumer("browser-only", [browserPath], mode, packageRoot, repoRoot, [
      "dist/plugin-api.d.ts",
      "dist/shared/apiTypes.d.ts",
      "dist/shared/declaredSessionStates.d.ts",
      "dist/shared/interactiveCard.d.ts",
      "dist/shared/machineStatus.d.ts",
      "dist/shared/pluginApiTypes.d.ts",
      "dist/shared/serviceRestart.d.ts",
      "dist/shared/thinkingLevels.d.ts",
    ]);
    assertStrictPluginConsumer("server-only", [serverPath], mode, packageRoot, repoRoot, [
      "dist/server-plugin-api.d.ts",
      "dist/shared/apiTypes.d.ts",
      "dist/shared/declaredSessionStates.d.ts",
      "dist/shared/interactiveCard.d.ts",
      "dist/shared/machineStatus.d.ts",
      "dist/shared/piWebStatusParsing.d.ts",
      "dist/shared/pluginApiTypes.d.ts",
      "dist/shared/thinkingLevels.d.ts",
    ], ["node"]);
    assertStrictPluginConsumer("dual-entry example", dualEntryPaths, mode, packageRoot, repoRoot, [
      "dist/plugin-api.d.ts",
      "dist/server-plugin-api.d.ts",
      "dist/shared/apiTypes.d.ts",
      "dist/shared/declaredSessionStates.d.ts",
      "dist/shared/interactiveCard.d.ts",
      "dist/shared/machineStatus.d.ts",
      "dist/shared/piWebStatusParsing.d.ts",
      "dist/shared/pluginApiTypes.d.ts",
      "dist/shared/serviceRestart.d.ts",
      "dist/shared/thinkingLevels.d.ts",
    ], ["node"]);
  }
}

async function assertPublicApiBaseline(packageRoot, repoRoot) {
  for (const declarationPath of publicApiDeclarationPaths) {
    const [actual, baseline] = await Promise.all([
      readFile(join(packageRoot, "dist", declarationPath), "utf8"),
      readFile(declarationPath === "core.d.ts" || declarationPath === "transcript.d.ts" || declarationPath.startsWith("ui/") ? join(repoRoot, "src", declarationPath) : join(repoRoot, "test-fixtures", "plugin-api-baseline", declarationPath), "utf8"),
    ]);
    if (normalizeLineEndings(actual) !== normalizeLineEndings(baseline)) {
      throw new Error(`Installed public API declaration differs from its committed baseline; update it only for an intentional API change: ${declarationPath}`);
    }
  }
}

async function assertInstalledDeclarationArtifacts(packageRoot) {
  const actualPaths = await packageDeclarationPaths(packageRoot);
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPackageDeclarationPaths)) {
    throw new Error(`Installed package declaration artifacts differ from the explicit public API set; update the baseline only for an intentional API change.\nExpected: ${JSON.stringify(expectedPackageDeclarationPaths, null, 2)}\nReceived: ${JSON.stringify(actualPaths, null, 2)}`);
  }
}

async function assertExampleCompatibilityFloor(packageRoot) {
  const manifestPath = join(packageRoot, "examples", "workspace-provider-plugin", "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const actualRange = manifest?.devDependencies?.["@gang-of-beads/pi-web"];
  if (actualRange !== workspaceProviderExamplePiWebRange) {
    throw new Error(`Installed workspace-provider example must require @gang-of-beads/pi-web ${workspaceProviderExamplePiWebRange}; received ${JSON.stringify(actualRange)}`);
  }
}

async function packageDeclarationPaths(packageRoot) {
  const declarationPaths = [];

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (directory === packageRoot && entry.name === "node_modules") continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.isFile() && isDeclarationPath(entry.name)) {
        declarationPaths.push(normalizePath(relative(packageRoot, path)));
      }
    }
  }

  await visit(packageRoot);
  return declarationPaths.sort();
}

function isDeclarationPath(path) {
  return path.endsWith(".d.ts") || path.endsWith(".d.mts") || path.endsWith(".d.cts");
}

function assertPublicApiResolution(consumerPath, compilerOptions, packageRoot) {
  const expectedDeclarations = new Map([
    ["@gang-of-beads/pi-web/core", join(packageRoot, "dist", "core.d.ts")],
    ["@gang-of-beads/pi-web/ui/pickers", join(packageRoot, "dist", "ui", "pickers.d.ts")],
    ["@gang-of-beads/pi-web/ui/sessions", join(packageRoot, "dist", "ui", "sessions.d.ts")],
    ["@gang-of-beads/pi-web/ui/settings", join(packageRoot, "dist", "ui", "settings.d.ts")],
    ["@gang-of-beads/pi-web/ui/composer", join(packageRoot, "dist", "ui", "composer.d.ts")],
    ["@gang-of-beads/pi-web/ui/transcript", join(packageRoot, "dist", "ui", "transcript.d.ts")],
    ["@gang-of-beads/pi-web/ui/tokens.css", join(packageRoot, "dist", "ui", "tokens.css.d.ts")],
    ["@gang-of-beads/pi-web/plugin-api", join(packageRoot, "dist", "plugin-api.d.ts")],
    ["@gang-of-beads/pi-web/server-plugin-api", join(packageRoot, "dist", "server-plugin-api.d.ts")],
  ]);
  for (const [specifier, expected] of expectedDeclarations) {
    const resolved = ts.resolveModuleName(specifier, consumerPath, compilerOptions, ts.sys).resolvedModule;
    if (resolved === undefined || canonicalPath(resolved.resolvedFileName) !== canonicalPath(expected)) {
      throw new Error(`${specifier} did not resolve to the installed public declaration under the consumer compiler mode`);
    }
  }

  for (const specifier of [
    "@gang-of-beads/pi-web/plugin-api/unstable",
    "@gang-of-beads/pi-web/dist/core",
    "@gang-of-beads/pi-web/dist/ui/pickers",
    "@gang-of-beads/pi-web/dist/ui/sessions",
    "@gang-of-beads/pi-web/dist/ui/settings",
    "@gang-of-beads/pi-web/dist/ui/composer",
    "@gang-of-beads/pi-web/dist/ui/transcript",
    "@gang-of-beads/pi-web/dist/ui/tokens.css",
    "@gang-of-beads/pi-web/dist/plugin-api",
    "@gang-of-beads/pi-web/dist/shared/pluginApiTypes",
    "@gang-of-beads/pi-web/package.json",
  ]) {
    if (ts.resolveModuleName(specifier, consumerPath, compilerOptions, ts.sys).resolvedModule !== undefined) {
      throw new Error(`Unsupported package path resolved from the installed package: ${specifier}`);
    }
  }
}

function assertStrictPluginConsumer(label, rootNames, mode, packageRoot, repoRoot, expectedPackageDeclarations, types = []) {
  const program = ts.createProgram({
    rootNames,
    options: {
      ...mode.options,
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      noEmit: true,
      skipLibCheck: false,
      types,
      verbatimModuleSyntax: true,
    },
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length > 0) {
    throw new Error(`${label} consumer failed under ${mode.name}:\n${formatDiagnostics(diagnostics, repoRoot)}`);
  }

  const realPackageRoot = canonicalPath(packageRoot);
  const sourcePaths = program.getSourceFiles().map((sourceFile) => canonicalPath(sourceFile.fileName));
  const packageDeclarations = sourcePaths
    .map((sourcePath) => normalizePath(relative(realPackageRoot, sourcePath)))
    .filter((sourcePath) => sourcePath.startsWith("dist/") && sourcePath.endsWith(".d.ts"))
    .sort();
  const expectedDeclarations = [...expectedPackageDeclarations].sort();
  if (JSON.stringify(packageDeclarations) !== JSON.stringify(expectedDeclarations)) {
    throw new Error(`${label} consumer loaded an unexpected installed declaration graph under ${mode.name}: ${JSON.stringify(packageDeclarations)}`);
  }

  const unrelatedDependencyMarkers = [
    "/node_modules/@earendil-works/pi-",
    "/node_modules/@anthropic-ai/",
    "/node_modules/@google/",
    "/node_modules/google-auth-library/",
    "/node_modules/google-logging-utils/",
    "/node_modules/@modelcontextprotocol/",
  ];
  const normalizedSourcePaths = sourcePaths.map(normalizePath);
  const unrelatedSources = normalizedSourcePaths.filter((sourcePath) =>
    unrelatedDependencyMarkers.some((marker) => sourcePath.includes(marker))
  );
  if (unrelatedSources.length > 0) {
    throw new Error(`${label} consumer loaded unrelated dependency declarations under ${mode.name}: ${JSON.stringify(unrelatedSources)}`);
  }
}

function canonicalPath(path) {
  return ts.sys.realpath?.(path) ?? resolve(path);
}

function normalizePath(path) {
  return path.split(sep).join("/");
}

function normalizeLineEndings(contents) {
  return contents.replaceAll("\r\n", "\n");
}

function formatDiagnostics(diagnostics, repoRoot) {
  return ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: () => repoRoot,
    getNewLine: () => "\n",
  });
}
