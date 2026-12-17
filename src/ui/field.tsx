import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full h-11 rounded-md border border-border-strong bg-surface px-3 text-[15px] text-text " +
  "placeholder:text-text-3 transition-colors duration-100 " +
  "focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/15";

type FieldShell = { label: string; hint?: ReactNode; error?: string; className?: string };

function Shell({
  id,
  label,
  hint,
  error,
  className,
  children,
}: FieldShell & { id: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-err`} className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-text-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type TextFieldProps = FieldShell & Omit<ComponentProps<"input">, "className">;

export function TextField({ label, hint, error, className, id, ...input }: TextFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <input
        id={fid}
        className={control}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        {...input}
      />
    </Shell>
  );
}

type TextAreaFieldProps = FieldShell & Omit<ComponentProps<"textarea">, "className">;

export function TextAreaField({ label, hint, error, className, id, ...rest }: TextAreaFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <textarea
        id={fid}
        rows={3}
        className={cn(control, "h-auto py-2.5")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        {...rest}
      />
    </Shell>
  );
}

export function CheckboxField({
  label,
  hint,
  className,
  id,
  ...rest
}: { label: ReactNode; hint?: ReactNode; className?: string } & Omit<ComponentProps<"input">, "type" | "className">) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <input
        id={fid}
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 rounded border-border-strong accent-[var(--accent)]"
        aria-describedby={hint ? `${fid}-hint` : undefined}
        {...rest}
      />
      <div>
        <label htmlFor={fid} className="text-[15px] text-text">
          {label}
        </label>
        {hint ? (
          <p id={`${fid}-hint`} className="text-sm text-text-2">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

type SelectFieldProps = FieldShell &
  Omit<ComponentProps<"select">, "className"> & { options: Array<{ value: string; label: string }> };

export function SelectField({ label, hint, error, className, id, options, ...select }: SelectFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <select
        id={fid}
        className={cn(control, "appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9")}
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235c5c55' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
        }}
        aria-invalid={error ? true : undefined}
        {...select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Shell>
  );
}
