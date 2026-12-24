import { copyFile, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const result = await build({
  entryPoints: ["src/client/src/ui/pickers.ts", "src/client/src/ui/transcript.ts"],
  splitting: true,
  chunkNames: "chunks/[hash]",
  define: { "import.meta.env.BASE_URL": JSON.stringify("./") },
  outdir: "dist/ui",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  metafile: true,
});
/** Shared elements must register once even when a page imports several optional entries. Check each reachable graph separately. */
function checkEntry(name, forbidden) {
  const files = new Set([`dist/ui/${name}.js`]);
  for (const file of files) {
    const output = result.metafile.outputs[file];
    const bad = Object.keys(output.inputs).filter(path => forbidden.test(path));
    if (bad.length) throw new Error(`${name} must work without the application: ${bad.join(", ")}`);
    for (const dependency of output.imports) if (!dependency.external) files.add(dependency.path);
  }
}
checkEntry("pickers", /^src\/client\/src\/(?:api(?:\/|\.ts$)|main\.ts$|controllers\/|core\/|plugins\/|runtime\/|components\/PiWebApp\.ts)/u);
checkEntry("transcript", /^src\/client\/src\/(?:api\/(?:clients|sockets)\.ts|main\.ts|controllers\/|core\/|pendingOutbox\.ts|runtime\/clientRuntime\.ts|plugins\/pluginHost\.ts|components\/(?:PiWebApp|PromptEditor)\.ts)/u);
for (const file of ["pickers.d.ts", "transcript.d.ts", "tokens.css.d.ts"]) await copyFile(`src/ui/${file}`, `dist/ui/${file}`);

/** Share the pre-JavaScript palette and scales without resetting the consuming page or claiming its viewport. */
const html = await readFile("src/client/index.html", "utf8");
const tokens = /<style id="pi-web-tokens">([\s\S]*?)<\/style>/u.exec(html)?.[1];
if (!tokens?.includes(":root") || !tokens.includes("--pi-surface:")) throw new Error("Missing PI WEB theme tokens");
await writeFile("dist/ui/tokens.css", tokens.replaceAll(":root", ":where(.pi-web)").trim() + "\n");
