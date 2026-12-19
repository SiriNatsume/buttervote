import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ResultEditor } from "@/components/result-editor";
import { requireAdmin } from "@/lib/auth";
import type { AdminResultDetail } from "@/lib/competition-results";
import { fetchAllRows } from "@/lib/supabase-pagination";
import { createRequiredServiceClient } from "@/lib/supabase/service";

export default async function AdminResultPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return notFound();
  const db = createRequiredServiceClient();
  const { data, error } = await db.rpc("get_result_admin", { p_result_id: id.data });
  if (error) throw new Error("读取最终排名失败。", { cause: error });
  if (!data) return notFound();
  const result = data as unknown as AdminResultDetail;
  const pages = result.tournament_id ? { data: [], error: null } : await fetchAllRows(() => db.from("site_pages")
    .select("id,title,visibility").order("title").order("id"));
  if (pages.error) throw new Error("读取 Markdown 页面列表失败。", { cause: pages.error });

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <Link href="/admin/results" className="text-sm underline">返回最终排名</Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{result.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{result.status === "published" ? "已发布" : "待发布"}</p>
        </div>
        {result.tournament_id && (
          <Link href={`/admin/tournaments/${result.tournament_id}/entries`} className="text-sm underline">参赛名单</Link>
        )}
      </header>
      <ResultEditor key={result.revision} result={result} pages={pages.data} />
      {result.source_contests.length > 0 && (
        <details className="rounded-xl border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-medium">排名依据</summary>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {result.source_contests.map(contest => (
              <li key={contest.id}>
                {contest.title
                  ? <Link href={`/contests/${contest.id}/results`} className="underline">{contest.title}</Link>
                  : `已删除的投票 ${contest.id}`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
