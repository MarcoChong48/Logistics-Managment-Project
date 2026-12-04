// The numbers on the boxes that somebody looks for (MASTER 19.4): as large as the compact progress count.

const SHOWN = 12;

export function PackageNumbers({ ids, className }: { ids: string[]; className?: string }) {
  const more = ids.length - SHOWN;
  return (
    <div className={className}>
      <ul aria-label="Package IDs" className="flex flex-wrap gap-x-5 text-[28px] font-bold leading-9 tabular">
        {ids.slice(0, SHOWN).map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
      {more > 0 && <p className="text-ink-muted">and {more} more</p>}
    </div>
  );
}
