import { copyFile } from "node:fs/promises";
import { build } from "esbuild";

/** The application supplies its own base URL and UI, not Vite or the browser plugin host. */
const result = await build({
  entryPoints: ["src/client/src/core/client.ts"],
  outfile: "dist/core.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  define: { "import.meta.env.BASE_URL": JSON.stringify("./") },
  metafile: true,
});
const ui = Object.keys(result.metafile.inputs).filter(path =>
  path.startsWith("src/client/src/components/") || path.startsWith("src/client/src/ui/") || path.endsWith("/plugins/pluginHost.ts") || /node_modules\/(?:lit(?:-html|-element)?|@lit|@codemirror)\//u.test(path));
if (ui.length) throw new Error(`The Core must not bundle the default UI or plugin host: ${ui.join(", ")}`);
for (const file of ["core.d.ts", "transcript.d.ts"]) await copyFile(`src/${file}`, `dist/${file}`);
