interface Props {
  heightClass?: string
}

export function LoadingSpinner({ heightClass = 'h-48' }: Props) {
  return (
    <div
      className={`bg-slate-800 rounded-xl p-5 border border-slate-700 ${heightClass} flex flex-col justify-between animate-pulse`}
      aria-label="Loading"
      role="status"
    >
      <div className="h-3.5 w-32 bg-slate-700 rounded" />
      <div className="space-y-2.5 my-auto">
        <div className="h-8 w-40 bg-slate-700/80 rounded" />
        <div className="h-3 w-56 bg-slate-700/60 rounded" />
      </div>
      <div className="h-3 w-24 bg-slate-700/50 rounded" />
    </div>
  )
}
