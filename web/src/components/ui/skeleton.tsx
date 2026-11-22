import { cn } from "cn"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("rounded-lg bg-muted bg-[linear-gradient(90deg,transparent_0%,var(--shimmer)_50%,transparent_100%)] bg-size-[200%_100%] bg-no-repeat motion-safe:animate-shimmer", className)}
      {...props}
    />
  )
}

export { Skeleton }
