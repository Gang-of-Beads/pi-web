import { copyFile, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

/** One graph gives every entry the same draft holds, session-id moves, direct routes and outbox page identity. */
const result = await build({
  entryPoints: {
    core: "src/client/src/core/client.ts",
    "ui/pickers": "src/client/src/ui/pickers.ts",
    "ui/transcript": "src/client/src/ui/transcript.ts",
    "ui/composer": "src/client/src/ui/composer.ts",
    "ui/sessions": "src/client/src/ui/sessions.ts",
    "ui/settings": "src/client/src/ui/settings.ts",
  },
  splitting: true,
  chunkNames: "browser/[hash]",
  define: { "import.meta.env.BASE_URL": JSON.stringify("./") },
  outdir: "dist",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  metafile: true,
});

/** A shared chunk counts against every entry that can load it. */
function checkEntry(name, forbidden) {
  const files = new Set([`dist/${name}.js`]);
  for (const file of files) {
    const output = result.metafile.outputs[file];
    const bad = Object.keys(output.inputs).filter(path => forbidden.test(path));
    if (bad.length) throw new Error(`Unexpected dependencies of ${name}: ${bad.join(", ")}`);
    for (const dependency of output.imports) if (!dependency.external) files.add(dependency.path);
  }
}
checkEntry("core", /^src\/client\/src\/(?:components\/|ui\/|main\.ts|plugins\/pluginHost\.ts)|node_modules\/(?:lit(?:-html|-element)?|@lit|@codemirror)\//u);
checkEntry("ui/pickers", /^src\/client\/src\/(?:api(?:\/|\.ts$)|main\.ts$|controllers\/|core\/|plugins\/|runtime\/|components\/(?:ChatView|PiWebApp|PromptEditor)\.ts)/u);
checkEntry("ui/sessions", /^src\/client\/src\/(?:api(?:\/|\.ts$)|main\.ts$|controllers\/|core\/|plugins\/|runtime\/|components\/(?:ChatView|PiWebApp|PromptEditor)\.ts)/u);
checkEntry("ui/settings", /^src\/client\/src\/(?:api\/(?:clients|sockets)\.ts|main\.ts$|controllers\/|core\/|plugins\/|runtime\/|components\/(?:ChatView|PiWebApp|PromptEditor|SettingsDialog)\.ts)/u);
checkEntry("ui/transcript", /^src\/client\/src\/(?:api\/(?:clients|sockets)\.ts|main\.ts|controllers\/|core\/|pendingOutbox\.ts|runtime\/clientRuntime\.ts|plugins\/pluginHost\.ts|components\/(?:PiWebApp|PromptEditor)\.ts)/u);
checkEntry("ui/composer", /^src\/client\/src\/(?:main\.ts|controllers\/|core\/|outboxEngine\.ts|runtime\/clientRuntime\.ts|plugins\/pluginHost\.ts|components\/(?:PiWebApp|ChatView)\.ts)/u);
for (const file of ["core.d.ts", "transcript.d.ts", "ui/pickers.d.ts", "ui/transcript.d.ts", "ui/composer.d.ts", "ui/sessions.d.ts", "ui/settings.d.ts", "ui/tokens.css.d.ts"]) {
  await copyFile(`src/${file}`, `dist/${file}`);
}

/** Share the pre-JavaScript palette and scales without resetting the consuming page or claiming its viewport. */
const html = await readFile("src/client/index.html", "utf8");
const tokens = /<style id="pi-web-tokens">([\s\S]*?)<\/style>/u.exec(html)?.[1];
if (!tokens?.includes(":root") || !tokens.includes("--pi-surface:")) throw new Error("Missing PI WEB theme tokens");
await writeFile("dist/ui/tokens.css", tokens.replaceAll(":root", ":where(.pi-web)").trim() + "\n");
