import fs from "node:fs";
import path from "node:path";

// Download for each published meter day: /data/2026-12-21. The published build has hourly totals
// only (the 10-second readings are kept private so nobody can tell when the housemates are home).
export async function GET(_req: Request, ctx: { params: Promise<{ day: string }> }) {
  const { day } = await ctx.params;
  const clean = day.replace(/\.csv$/, "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return new Response("not found", { status: 404 });
  const raw = path.join(process.cwd(), "data", "telemetry", `${clean}.csv`);
  const hourly = path.join(process.cwd(), "data", "public", "hourly", `${clean}.csv`);
  const file = fs.existsSync(raw) ? raw : hourly;
  if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="gridguard-001-${clean}${file === hourly ? "-hourly" : ""}.csv"`,
    },
  });
}
