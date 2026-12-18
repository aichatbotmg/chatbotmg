// Minimal static server for examples/demo-site on http://localhost:4000 (no dependencies).
// It plays the role of an external website on a different origin from the chatbot app.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../examples/demo-site/", import.meta.url));
const port = Number(process.env.DEMO_PORT ?? 4000);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  // SPA-style fallback: unknown routes serve spa.html, "/" serves index.html.
  let file = path === "/" ? "index.html" : normalize(path).replace(/^([/\\])+/, "");
  if (file.includes("..")) file = "index.html";
  try {
    const body = await readFile(join(root, file));
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    const body = await readFile(join(root, "spa.html"));
    res.writeHead(200, { "Content-Type": types[".html"] });
    res.end(body);
  }
}).listen(port, () => console.info(`Demo host website: http://localhost:${port}`));
