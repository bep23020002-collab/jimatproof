import fs from "node:fs";
import path from "node:path";

// Hourly outdoor weather for Sibu (Open-Meteo), as stored in the repository.
export async function GET() {
  const file = path.join(process.cwd(), "data", "weather.json");
  if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { "content-type": "application/json; charset=utf-8" } });
}
