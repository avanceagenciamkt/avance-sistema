import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, Info, XCircle } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

/** `flush`: sem margem interna, para listas que vão de borda a borda. */
export function Card({ className, flush, ...rest }: ComponentProps<"section"> & { flush?: boolean }) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-lg border border-border bg-surface shadow-card",
        !flush && "p-5",
        className,
      )}
      {...rest}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-semibold text-text">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-text-2">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/**
 * Link de volta acima do título.
 * `mobileOnly`: só no celular, para páginas que lá ficam dentro de "Mais"
 * (no computador elas já estão no menu lateral).
 */
export type BackLink = { href: string; label: string; mobileOnly?: boolean };

export function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  back?: BackLink;
}) {
  return (
    <>
      {back ? (
        <Link
          href={back.href}
          className={cn(
            "-ml-2 mb-3 inline-flex h-9 items-center gap-1 rounded-md pl-1 pr-3 text-[15px] font-medium text-text-2 hover:bg-surface-2 hover:text-text",
            back.mobileOnly && "md:hidden",
          )}
        >
          <ChevronLeft aria-hidden className="size-5" />
          {back.label}
        </Link>
      ) : null}
      <PageTitle title={title} description={description} action={action} />
    </>
  );
}

function PageTitle({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
        {description ? <p className="mt-1 text-[15px] text-text-2">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}

type Tone = "info" | "success" | "warning" | "danger";
const tones: Record<Tone, { box: string; Icon: typeof Info }> = {
  info: { box: "bg-surface-2 text-text border-border", Icon: Info },
  success: { box: "bg-success-soft text-success border-success/20", Icon: CheckCircle2 },
  warning: { box: "bg-warning-soft text-warning border-warning/20", Icon: AlertTriangle },
  danger: { box: "bg-danger-soft text-danger border-danger/20", Icon: XCircle },
};

export function Alert({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  const { box, Icon } = tones[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm", box)}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Badge({ children, tone = "info" }: { children: ReactNode; tone?: Tone }) {
  const map: Record<Tone, string> = {
    info: "bg-surface-2 text-text-2",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
  };
  return (
    <span className={cn("inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-medium", map[tone])}>
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon ? <div className="mb-3 text-text-3 [&_svg]:size-8">{icon}</div> : null}
      <p className="font-medium text-text">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-sm text-text-2">{children}</div> : null}
    </div>
  );
}
