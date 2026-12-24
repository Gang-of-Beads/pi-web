import { execFile } from "node:child_process";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
describe("production build contents", () => {
  it("builds bundled plugins before every development sessiond entrypoint", async () => {
    const metadata: unknown = JSON.parse(
      await readFile(join(repoRoot, "package.json"), "utf8"),
    );
    if (!isRecord(metadata) || !isRecord(metadata["scripts"]))
      throw new Error("package.json scripts are missing");

    const scripts = metadata["scripts"];
    expect(scripts["dev"]).toContain("pnpm run dev:sessiond");
    for (const scriptName of ["dev:sessiond", "start:sessiond"] as const) {
      const command = scripts[scriptName];
      if (typeof command !== "string")
        throw new Error(`package.json script is missing: ${scriptName}`);
      expect(command).toMatch(/^pnpm run build:plugins && /u);
      expect(command).toContain("src/server/sessiond.ts");
    }
  });

  // Constructing the full compiler graph can exceed Vitest's default timeout under parallel-suite CPU contention.
  it(
    "keeps test-support modules out of the TypeScript build graph",
    { timeout: 15_000 },
    () => {
      const buildConfig = readBuildConfig();
      const program = ts.createProgram({
        rootNames: buildConfig.fileNames,
        options: buildConfig.options,
      });
      const projectSources = program
        .getSourceFiles()
        .map((sourceFile) =>
          normalizePath(relative(repoRoot, sourceFile.fileName)),
        )
        .filter((path) => path.startsWith("src/"));

      expect(projectSources).toContain("src/server/web/app.ts");
      expect(projectSources.filter(isTestSupportPath)).toEqual([]);
    },
  );

  it("keeps test-support artifacts out of the npm tarball", async () => {
    const fixtureRoot = await mkdtemp(
      join(tmpdir(), "pi-web-package-contents-"),
    );
    try {
      const fixtureDist = join(fixtureRoot, "dist", "server");
      const fixtureUi = join(fixtureRoot, "dist", "ui");
      await mkdir(fixtureUi, { recursive: true });
      await mkdir(fixtureDist, { recursive: true });
      await Promise.all([
        writeFixtureManifest(fixtureRoot),
        writeFile(join(fixtureUi, "pickers.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "pickers.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "sessions.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "settings.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "sessions.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "settings.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "composer.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "composer.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "transcript.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "transcript.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureRoot, "dist", "transcript.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureUi, "tokens.css"), "", "utf8"),
        writeFile(join(fixtureUi, "tokens.css.d.ts"), "export {};\n", "utf8"),
        writeFile(join(fixtureRoot, "dist", "core.js"), "export {};\n", "utf8"),
        writeFile(join(fixtureRoot, "dist", "core.d.ts"), "export {};\n", "utf8"),
        writeFile(
          join(fixtureRoot, "dist", "plugin-api.d.ts"),
          "export {};\n",
          "utf8",
        ),
        writeFile(
          join(fixtureRoot, "dist", "server-plugin-api.d.ts"),
          "export {};\n",
          "utf8",
        ),
        writeFile(join(fixtureDist, "app.js"), "export {};\n", "utf8"),
        writeFile(
          join(fixtureDist, "app.testSupport.js"),
          "export {};\n",
          "utf8",
        ),
        writeFile(join(fixtureDist, "app.testSupport.js.map"), "{}\n", "utf8"),
      ]);

      const stdout = await runPnpm(
        ["pack", "--dry-run", "--json", "--config.ignore-scripts=true"],
        fixtureRoot,
      );
      const packagedFiles = packageFilePaths(stdout);

      expect(packagedFiles).toEqual(
        expect.arrayContaining([
          "dist/core.js",
          "dist/core.d.ts",
          "dist/ui/pickers.js",
          "dist/ui/pickers.d.ts",
          "dist/ui/sessions.js",
          "dist/ui/settings.js",
          "dist/ui/sessions.d.ts",
          "dist/ui/settings.d.ts",
          "dist/ui/composer.js",
          "dist/ui/composer.d.ts",
          "dist/ui/transcript.js",
          "dist/ui/transcript.d.ts",
          "dist/transcript.d.ts",
          "dist/ui/tokens.css",
          "dist/ui/tokens.css.d.ts",
          "dist/plugin-api.d.ts",
          "dist/server-plugin-api.d.ts",
          "dist/server/app.js",
        ]),
      );
      expect(packagedFiles).not.toContain("dist/plugin-api/unstable.d.ts");
      expect(packagedFiles).not.toContain("plugin-api.d.ts");
      expect(packagedFiles).not.toContain("server-plugin-api.d.ts");
      expect(packagedFiles.filter(isTestSupportPath)).toEqual([]);
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  });

  it("exports and maps the browser Core, UI kit and plugin API subpaths", async () => {
    const metadata: unknown = JSON.parse(
      await readFile(join(repoRoot, "package.json"), "utf8"),
    );
    if (!isRecord(metadata)) throw new Error("package.json was not an object");

    expect(metadata["exports"]).toEqual({
      "./core": {
        types: "./dist/core.d.ts",
        import: "./dist/core.js",
      },
      "./ui/pickers": {
        types: "./dist/ui/pickers.d.ts",
        import: "./dist/ui/pickers.js",
      },
      "./ui/composer": {
        types: "./dist/ui/composer.d.ts",
        import: "./dist/ui/composer.js",
      },
      "./ui/sessions": {
        types: "./dist/ui/sessions.d.ts",
        import: "./dist/ui/sessions.js",
      },
      "./ui/settings": {
        types: "./dist/ui/settings.d.ts",
        import: "./dist/ui/settings.js",
      },
      "./ui/transcript": {
        types: "./dist/ui/transcript.d.ts",
        import: "./dist/ui/transcript.js",
      },
      "./ui/tokens.css": {
        types: "./dist/ui/tokens.css.d.ts",
        default: "./dist/ui/tokens.css",
      },
      "./plugin-api": {
        types: "./dist/plugin-api.d.ts",
        import: "./dist/plugin-api.js",
        default: "./dist/plugin-api.js",
      },
      "./server-plugin-api": {
        types: "./dist/server-plugin-api.d.ts",
        import: "./dist/server-plugin-api.js",
      },
    });
    expect(metadata["typesVersions"]).toEqual({
      "*": {
        core: ["dist/core.d.ts"],
        "ui/pickers": ["dist/ui/pickers.d.ts"],
        "ui/composer": ["dist/ui/composer.d.ts"],
        "ui/sessions": ["dist/ui/sessions.d.ts"],
        "ui/settings": ["dist/ui/settings.d.ts"],
        "ui/transcript": ["dist/ui/transcript.d.ts"],
        "ui/tokens.css": ["dist/ui/tokens.css.d.ts"],
        "plugin-api": ["dist/plugin-api.d.ts"],
        "server-plugin-api": ["dist/server-plugin-api.d.ts"],
      },
    });
  });

  it("matches the committed browser and server plugin API declaration baseline", async () => {
    const fixtureRoot = await mkdtemp(
      join(tmpdir(), "pi-web-plugin-api-baseline-"),
    );
    try {
      emitPluginApiDeclarations(fixtureRoot);
      const baselineRoot = join(
        repoRoot,
        "test-fixtures",
        "plugin-api-baseline",
      );
      // Compare the whole emitted tree, not a list: a file left off a list changes unheld.
      const declarations = (root: string, files: string[]) =>
        files
          .map((path) => normalizePath(relative(root, path)))
          .filter((path) => path.endsWith(".d.ts"))
          .sort();
      const emitted = declarations(
        fixtureRoot,
        await recursiveFiles(fixtureRoot),
      );
      const baselined = declarations(
        baselineRoot,
        await recursiveFiles(baselineRoot),
      );
      expect(
        emitted,
        "the emitted declaration tree changed; update the baseline only for an intentional public API change",
      ).toEqual(baselined);
      for (const declarationPath of emitted) {
        const [actual, baseline] = await Promise.all([
          readFile(join(fixtureRoot, declarationPath), "utf8"),
          readFile(join(baselineRoot, declarationPath), "utf8"),
        ]);
        expect(
          normalizeLineEndings(actual),
          `${declarationPath} changed; update the baseline only for an intentional public API change`,
        ).toBe(normalizeLineEndings(baseline));
        // Transitive modules may carry internal shapes; only the entry declarations are the contract.
        if (
          declarationPath === "plugin-api.d.ts" ||
          declarationPath === "server-plugin-api.d.ts"
        ) {
          expect(
            actual,
            `${declarationPath} must not expose the host-internal terminal command-run filter`,
          ).not.toContain("TerminalCommandRunFilter");
        }
      }
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  });

  // This exercises the same command a clean development startup runs, including
  // typechecking, copying package metadata, and transpiling the complete import graph.
  it(
    "builds package-complete importable bundled server plugins without prior output",
    { timeout: 60_000 },
    async () => {
      const fixtureRoot = await mkdtemp(
        join(tmpdir(), "pi-web-clean-plugin-build-"),
      );
      try {
        await createCleanPluginBuildFixture(fixtureRoot);
        await runPnpm(["run", "build:plugins"], fixtureRoot, 60_000);

        const sourcePlugins = await bundledServerPlugins(
          join(fixtureRoot, "pi-web-plugins"),
        );
        const builtPluginsRoot = join(fixtureRoot, "dist", "pi-web-plugins");
        const builtPlugins = await bundledServerPlugins(builtPluginsRoot);
        expect(sourcePlugins.length).toBeGreaterThan(0);
        expect(
          sourcePlugins.every((plugin) => plugin.moduleType === "module"),
        ).toBe(true);
        expect(builtPlugins).toEqual(sourcePlugins);

        for (const plugin of builtPlugins) {
          const moduleUrl = pathToFileURL(
            join(
              builtPluginsRoot,
              plugin.packageDirectory,
              plugin.serverModule,
            ),
          );
          moduleUrl.searchParams.set("cleanBuild", plugin.id);
          const imported: unknown = await import(moduleUrl.href);
          if (!isRecord(imported))
            throw new Error(
              `Built server plugin did not import as a module: ${plugin.id}`,
            );
          const pluginExport = imported["default"];
          if (!isRecord(pluginExport))
            throw new Error(
              `Built server plugin has no default object export: ${plugin.id}`,
            );
          expect(pluginExport["apiVersion"]).toBe(1);
          expect(typeof pluginExport["activate"]).toBe("function");
        }

        const stdout = await runPnpm(
          ["pack", "--dry-run", "--json", "--config.ignore-scripts=true"],
          fixtureRoot,
        );
        const packagedFiles = packageFilePaths(stdout);
        const builtPluginFiles = (await recursiveFiles(builtPluginsRoot))
          .map((path) => normalizePath(relative(fixtureRoot, path)))
          .sort();
        expect(
          packagedFiles
            .filter((path) => path.startsWith("dist/pi-web-plugins/"))
            .sort(),
        ).toEqual(builtPluginFiles);
        expect(
          builtPluginFiles.some((path) => /\.(?:test|spec)\./u.test(path)),
        ).toBe(false);
      } finally {
        await rm(fixtureRoot, { recursive: true, force: true });
      }
    },
  );
});

interface BundledServerPlugin {
  packageDirectory: string;
  id: string;
  serverModule: string;
  moduleType: unknown;
}

async function createCleanPluginBuildFixture(
  fixtureRoot: string,
): Promise<void> {
  await mkdir(join(fixtureRoot, "scripts"), { recursive: true });
  await Promise.all([
    cp(join(repoRoot, "src"), join(fixtureRoot, "src"), { recursive: true }),
    cp(join(repoRoot, "pi-web-plugins"), join(fixtureRoot, "pi-web-plugins"), {
      recursive: true,
    }),
    copyFile(join(repoRoot, "package.json"), join(fixtureRoot, "package.json")),
    copyFile(
      join(repoRoot, "tsconfig.json"),
      join(fixtureRoot, "tsconfig.json"),
    ),
    copyFile(
      join(repoRoot, "tsconfig.plugins.json"),
      join(fixtureRoot, "tsconfig.plugins.json"),
    ),
    copyFile(
      join(repoRoot, "tsconfig.plugin-api.json"),
      join(fixtureRoot, "tsconfig.plugin-api.json"),
    ),
    copyFile(
      join(repoRoot, "scripts", "build-plugins.mjs"),
      join(fixtureRoot, "scripts", "build-plugins.mjs"),
    ),
    copyFile(
      join(repoRoot, "scripts", "pluginModuleSpecifiers.mjs"),
      join(fixtureRoot, "scripts", "pluginModuleSpecifiers.mjs"),
    ),
    symlink(
      join(repoRoot, "node_modules"),
      join(fixtureRoot, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    ),
  ]);
}

async function bundledServerPlugins(
  pluginsRoot: string,
): Promise<BundledServerPlugin[]> {
  const plugins: BundledServerPlugin[] = [];
  for (const entry of await readdir(pluginsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const metadata: unknown = JSON.parse(
      await readFile(join(pluginsRoot, entry.name, "package.json"), "utf8"),
    );
    if (!isRecord(metadata))
      throw new Error(
        `Bundled plugin package metadata is invalid: ${entry.name}`,
      );
    const piWeb = metadata["piWeb"];
    if (!isRecord(piWeb)) continue;
    const declarations = piWeb["plugins"];
    if (!Array.isArray(declarations))
      throw new Error(`Bundled plugin declarations are invalid: ${entry.name}`);

    for (const declaration of declarations) {
      if (!isRecord(declaration))
        throw new Error(`Bundled plugin declaration is invalid: ${entry.name}`);
      const serverModule = declaration["serverModule"];
      if (serverModule === undefined) continue;
      const id = declaration["id"];
      if (typeof id !== "string" || typeof serverModule !== "string") {
        throw new Error(
          `Bundled server plugin declaration is invalid: ${entry.name}`,
        );
      }
      plugins.push({
        packageDirectory: entry.name,
        id,
        serverModule,
        moduleType: metadata["type"],
      });
    }
  }
  return plugins.sort(
    (left, right) =>
      left.packageDirectory.localeCompare(right.packageDirectory) ||
      left.id.localeCompare(right.id) ||
      left.serverModule.localeCompare(right.serverModule),
  );
}

async function recursiveFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...(await recursiveFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function emitPluginApiDeclarations(outDir: string): void {
  const configPath = join(repoRoot, "tsconfig.plugin-api.json");
  const config = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(diagnostic) {
        throw new Error(formatDiagnostics([diagnostic]));
      },
    },
  );
  if (config === undefined) throw new Error(`Unable to parse ${configPath}`);
  if (config.errors.length > 0)
    throw new Error(formatDiagnostics(config.errors));

  const program = ts.createProgram({
    rootNames: config.fileNames,
    options: { ...config.options, outDir },
  });
  const emitResult = program.emit();
  const diagnostics = [
    ...ts.getPreEmitDiagnostics(program),
    ...emitResult.diagnostics,
  ];
  if (diagnostics.length > 0) throw new Error(formatDiagnostics(diagnostics));
  if (emitResult.emitSkipped)
    throw new Error("Plugin API declaration emit was skipped");
}

function readBuildConfig(): ts.ParsedCommandLine {
  const configPath = join(repoRoot, "tsconfig.build.json");
  const config = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(diagnostic) {
        throw new Error(formatDiagnostics([diagnostic]));
      },
    },
  );
  if (config === undefined) throw new Error(`Unable to parse ${configPath}`);
  if (config.errors.length > 0)
    throw new Error(formatDiagnostics(config.errors));
  return config;
}

function formatDiagnostics(diagnostics: readonly ts.Diagnostic[]): string {
  return ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: () => repoRoot,
    getNewLine: () => "\n",
  });
}

async function writeFixtureManifest(fixtureRoot: string): Promise<void> {
  const manifest: unknown = JSON.parse(
    await readFile(join(repoRoot, "package.json"), "utf8"),
  );
  if (!isRecord(manifest)) throw new Error("package.json was not an object");
  delete manifest["scripts"];
  await writeFile(
    join(fixtureRoot, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
}

function normalizePath(path: string): string {
  return path.split(sep).join("/");
}

function normalizeLineEndings(contents: string): string {
  return contents.replaceAll("\r\n", "\n");
}

function isTestSupportPath(path: string): boolean {
  return path.includes(".testSupport.");
}

/**
 * The fixtures link the repository's node_modules, so pnpm must run the script as it is: with
 * its verify-deps-before-run check on, pnpm 12 tried to install into the linked node_modules
 * whenever the fixture's fresh package.json looked newer than the last check, and failed.
 */
function runPnpm(
  args: string[],
  cwd: string,
  timeoutMs = 30_000,
): Promise<string> {
  return execUtf8(
    process.platform === "win32" ? "pnpm.cmd" : "pnpm",
    args,
    cwd,
    timeoutMs,
    process.platform === "win32",
  );
}

function execUtf8(
  file: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  shell: boolean,
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      file,
      args,
      {
        cwd,
        shell,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
        timeout: timeoutMs,
        env: { ...process.env, pnpm_config_verify_deps_before_run: "false" },
      },
      (error, stdout) => {
        if (error !== null) {
          reject(error instanceof Error ? error : new Error("Command failed"));
          return;
        }
        resolvePromise(stdout);
      },
    );
  });
}

function packageFilePaths(output: string): string[] {
  const packResult: unknown = JSON.parse(output);
  if (!isRecord(packResult))
    throw new Error("pnpm pack result was not an object");
  const filesValue = packResult["files"];
  if (!Array.isArray(filesValue))
    throw new Error("pnpm pack result did not include files");
  const files: unknown[] = filesValue;

  return files.map((file) => {
    if (!isRecord(file) || typeof file["path"] !== "string") {
      throw new Error("pnpm pack returned an invalid file entry");
    }
    return file["path"];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
