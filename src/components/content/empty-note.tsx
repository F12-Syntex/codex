/** Nothing here yet: what this place is for, and what to do about it. */
export function EmptyNote({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="max-w-md py-10">
      <h2 className="text-title text-label">{title}</h2>
      <p className="mt-2 text-base text-pretty text-label-secondary">{children}</p>
      {action && <div className="mt-5 flex gap-2">{action}</div>}
    </div>
  );
}
