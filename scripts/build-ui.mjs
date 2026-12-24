import { copyFile, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const result = await build({
  entryPoints: ["src/client/src/ui/pickers.ts"],
  outdir: "dist/ui",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  metafile: true,
});
const forbidden = Object.keys(result.metafile.inputs).filter(path =>
  /^src\/client\/src\/(?:api(?:\/|\.ts$)|main\.ts$|controllers\/|core\/|plugins\/|runtime\/|components\/PiWebApp\.ts)/u.test(path));
if (forbidden.length) throw new Error(`Pickers must work without a client or application: ${forbidden.join(", ")}`);
for (const file of ["pickers.d.ts", "tokens.css.d.ts"]) await copyFile(`src/ui/${file}`, `dist/ui/${file}`);

/** Share the pre-JavaScript palette and scales without resetting the consuming page or claiming its viewport. */
const html = await readFile("src/client/index.html", "utf8");
const tokens = /<style id="pi-web-tokens">([\s\S]*?)<\/style>/u.exec(html)?.[1];
if (!tokens?.includes(":root") || !tokens.includes("--pi-surface:")) throw new Error("Missing PI WEB theme tokens");
await writeFile("dist/ui/tokens.css", tokens.replaceAll(":root", ":where(.pi-web)").trim() + "\n");
