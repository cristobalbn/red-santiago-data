/** Re-mounts when switching analysis tabs, so only the tab content settles in. */
export default function NetworkTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter flex min-w-0 flex-col gap-7">{children}</div>;
}
