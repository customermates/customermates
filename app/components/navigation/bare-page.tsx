export function BarePage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-y-auto print:block print:h-auto print:overflow-visible">
      {children}
    </div>
  );
}
