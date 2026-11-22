/** Re-mounts on every navigation, so each page settles in once (skipped with reduced motion). */
export default function PlatformTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter flex min-w-0 flex-1 flex-col gap-7">{children}</div>;
}
