export function CandidateDisplayWorks({ works }: { works?: string[] }) {
  if (!works?.length) return null;
  const text = works.join("、");
  return <span className="block truncate text-xs font-normal text-muted-foreground" title={text}>{text}</span>;
}
