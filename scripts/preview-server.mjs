import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repository = resolve(fileURLToPath(new URL("../", import.meta.url)));
// Test-only static server: serve either the Pages tree or an isolated build inside the checkout.
const root = resolve(repository, process.argv[2] ?? ".");
if (root !== repository && !root.startsWith(repository + sep)) throw new Error("Preview directory must be inside the checkout");
const port = Number(process.env.PORT || 4173);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end("Method not allowed");
    return;
  }
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname.replace(/^\/our-wishlist(?=\/)/, "");
    const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
    const path = resolve(root, rel);
    if (path !== resolve(root, "index.html") && !path.startsWith(root + sep)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const body = await readFile(path);
    res.writeHead(200, {
      "Content-Type": mime[extname(path)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (error) {
    res.writeHead(error && error.code === "ENOENT" ? 404 : 500);
    res.end("Not found");
  }
});
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`OurWishlist preview server: http://127.0.0.1:${port}\n`);
});
