import Link from "next/link";
import { FormSubmitButton } from "@/components/form-submit-button";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Input } from "@/components/ui/input";
import { createHistoricalResultAction } from "@/lib/actions/result-actions";
import { requireAdmin } from "@/lib/auth";
import { fetchAllRows } from "@/lib/supabase-pagination";
import { createRequiredServiceClient } from "@/lib/supabase/service";

export default async function AdminResultsPage() {
  await requireAdmin();
  const db = createRequiredServiceClient();
  const { data: results, error } = await fetchAllRows(() => db.from("results")
    .select("id,title,event_date,tournament_id,status")
    .order("event_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false }).order("id"));
  if (error) throw new Error("读取最终排名失败。", { cause: error });

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <Link href="/admin" className="text-sm underline">返回后台</Link>
      <h1 className="text-2xl font-semibold">最终排名</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TransitionActionForm action={createHistoricalResultAction} className="flex flex-wrap gap-2">
          <Input name="title" aria-label="历史榜单标题" placeholder="历史榜单标题"
            maxLength={160} required className="w-52" />
          <FormSubmitButton>创建历史榜单</FormSubmitButton>
        </TransitionActionForm>
        <Link href="/admin/tournaments" className="text-sm underline">前往赛制工具</Link>
      </div>
      {results.length === 0 ? <p className="text-muted-foreground">尚无最终排名榜单。</p> : (
        <ul className="divide-y rounded-xl border bg-card">
          {results.map(result => (
            <li key={result.id}>
              <Link href={`/admin/results/${result.id}`} className="flex items-center justify-between gap-4 p-4 hover:bg-muted/40">
                <div>
                  <p className="font-medium">{result.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[result.tournament_id ? "站内赛事" : "历史赛事", result.event_date].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {result.status === "published" ? "已发布" : "待发布"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
