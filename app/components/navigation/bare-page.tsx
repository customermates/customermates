export function BarePage({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh min-h-0 flex-col overflow-y-auto">{children}</div>;
}
