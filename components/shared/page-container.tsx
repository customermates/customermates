import { cn } from "@/core/utils/cn";

type Props = {
  className?: string;
  children: React.ReactNode;
  padded?: boolean;
  heading?: string;
};

export function PageContainer({ className, children, padded = true, heading }: Props) {
  return (
    <div
      className={cn(
        "flex flex-1 flex-col min-w-0 overflow-y-auto overflow-x-clip",
        padded && "gap-6 p-4 md:p-6",
        className,
      )}
      id="scroll-container"
    >
      {heading ? <h1 className="sr-only">{heading}</h1> : null}

      {children}
    </div>
  );
}
