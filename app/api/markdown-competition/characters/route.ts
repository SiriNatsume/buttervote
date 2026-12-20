import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth";
import { loadCompetitionCharacters } from "@/lib/markdown-competition-characters";
import { MAX_COMPETITION_CHARACTERS } from "@/lib/markdown-competition";

const requestSchema = z.array(z.string().uuid()).max(MAX_COMPETITION_CHARACTERS);

export async function POST(request: Request) {
  if ((await getCurrentProfile())?.role !== "admin")
    return Response.json({ error: "无权访问。" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "角色引用无效。" }, { status: 400 });
  try {
    return Response.json(await loadCompetitionCharacters([...new Set(parsed.data.map(id => id.toLowerCase()))]));
  } catch (error) {
    console.error("[markdown-competition] character lookup failed", error);
    return Response.json({ error: "读取历史参赛者失败。" }, { status: 500 });
  }
}
