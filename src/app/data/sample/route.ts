import fs from "node:fs";
import path from "node:path";

// The /try sample house, precomputed from the private readings with every use time rounded to the hour.
export async function GET() {
  const file = path.join(process.cwd(), "data", "public", "sample.json");
  if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { "content-type": "application/json" } });
}
