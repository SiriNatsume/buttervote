import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { formatResultRank, type ResultDetail } from "@/lib/competition-results";
import { sitePageHref } from "@/lib/site-pages";
import { createClient } from "@/lib/supabase/server";

export default async function PublishedResultPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return notFound();
  const db = await createClient();
  const { data, error } = await db.rpc("get_published_result", { p_result_id: id.data });
  if (error) throw new Error("读取最终排名失败。", { cause: error });
  if (!data) return notFound();
  const result = data as unknown as ResultDetail;

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:py-12">
      <header className="space-y-3">
        <h1 className="text-3xl font-semibold">{result.title}</h1>
        <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
          {result.event_date && <time dateTime={result.event_date}>{result.event_date}</time>}
          {result.page && <Link href={sitePageHref(result.page.slug)} className="underline">{result.page.title}</Link>}
        </div>
      </header>
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/40">
            <tr>
              <th scope="col" className="w-20 p-3">名次</th>
              <th scope="col" className="p-3">角色</th>
              <th scope="col" className="p-3">止步阶段</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {result.placements.map(row => (
              <tr key={row.id}>
                <td className="p-3 font-medium tabular-nums">{formatResultRank(row.rank_from, row.rank_to)}</td>
                <td className="p-3">{row.name}</td>
                <td className="p-3 text-muted-foreground">{row.finish_stage ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
