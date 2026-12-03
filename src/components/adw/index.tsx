"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export { Icon } from "./Icon";

type Variant = "flat" | "suggested" | "destructive" | "destructive-text" | "osd" | "";

export function Button({
  icon,
  label,
  children,
  variant = "",
  pill,
  circular,
  size,
  className,
  title,
  ...rest
}: {
  icon?: IconName | string;
  label?: string;
  variant?: Variant;
  pill?: boolean;
  circular?: boolean;
  size?: "large" | "huge";
  children?: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const imageOnly = icon && !label && !children;
  const cls = [
    "btn",
    variant,
    pill && "pill",
    circular && "circular",
    size,
    imageOnly && "image",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button type="button" className={cls} title={title} aria-label={imageOnly ? title : undefined} {...rest}>
      {icon && <Icon name={icon} />}
      {label}
      {children}
    </button>
  );
}

export function HeaderBar({
  start,
  end,
  title,
  className,
}: {
  start?: ReactNode;
  end?: ReactNode;
  title?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`headerbar${className ? ` ${className}` : ""}`}>
      <div className="start">{start}</div>
      <div style={{ minWidth: 0, display: "flex", justifyContent: "center" }}>{title}</div>
      <div className="end">{end}</div>
    </header>
  );
}

export function WindowTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="window-title">
      <span className="title">{title}</span>
      {subtitle && <span className="subtitle">{subtitle}</span>}
    </div>
  );
}

export function Spinner({ large }: { large?: boolean }) {
  return <span className={`spinner${large ? " large" : ""}`} role="progressbar" aria-label="Loading" />;
}

export function StatusPage({
  icon,
  graphic,
  title,
  description,
  children,
  compact,
}: {
  icon?: IconName | string;
  graphic?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="status-page">
      {graphic ??
        (icon && <Icon name={icon} className={`big-icon${compact ? " compact" : ""}`} />)}
      <h1 className="title-1">{title}</h1>
      {description && <p>{description}</p>}
      {children}
    </div>
  );
}

export function Banner({
  children,
  action,
  tone = "accent",
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
  tone?: "accent" | "warning" | "error";
}) {
  return (
    <div className={`banner${tone === "accent" ? "" : ` ${tone}`}`} role="status">
      <span>{children}</span>
      {action && <Button label={action.label} onClick={action.onClick} variant={tone === "accent" ? "suggested" : ""} />}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    />
  );
}

export function Group({
  title,
  description,
  suffix,
  children,
}: {
  title?: string;
  description?: ReactNode;
  suffix?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="group">
      {(title || description || suffix) && (
        <div className="group-header">
          <div className="titles">
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {suffix}
        </div>
      )}
      <div className="boxed-list">{children}</div>
    </section>
  );
}

export function ActionRow({
  title,
  subtitle,
  prefix,
  suffix,
  onClick,
  chevron,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  prefix?: ReactNode;
  suffix?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  className?: string;
}) {
  const inner = (
    <>
      {prefix && <span className="prefix">{prefix}</span>}
      <span className="titles">
        <span className="title">{title}</span>
        {subtitle && <span className="subtitle">{subtitle}</span>}
      </span>
      {(suffix || chevron) && (
        <span className="suffix">
          {suffix}
          {chevron && <Icon name="next" className="dim-icon" />}
        </span>
      )}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`row${className ? ` ${className}` : ""}`} onClick={onClick}>
        {inner}
      </button>
    );
  }
  return <div className={`row${className ? ` ${className}` : ""}`}>{inner}</div>;
}

export function ButtonRow({
  label,
  icon,
  tone,
  onClick,
  disabled,
}: {
  label: string;
  icon?: IconName | string;
  tone?: "accent" | "destructive";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={`row button-row-style${tone ? ` ${tone}` : ""}`} onClick={onClick} disabled={disabled}>
      {icon && <Icon name={icon} />}
      {label}
    </button>
  );
}

export function SwitchRow({
  title,
  subtitle,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  subtitle?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="row activatable" onClick={() => !disabled && onChange(!checked)} style={disabled ? { opacity: 0.5 } : undefined}>
      <span className="titles">
        <span className="title">{title}</span>
        {subtitle && <span className="subtitle" style={{ whiteSpace: "normal" }}>{subtitle}</span>}
      </span>
      <span className="suffix">
        <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} />
      </span>
    </div>
  );
}

export function EntryRow({
  title,
  value,
  onChange,
  onCommit,
  placeholder,
  type = "text",
  multiline,
  autoFocus,
  inputMode,
  autoComplete,
}: {
  title: string;
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  placeholder?: string;
  type?: string;
  multiline?: boolean;
  autoFocus?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div className="entry-row">
      <label htmlFor={id}>{title}</label>
      {multiline ? (
        <textarea
          id={id}
          rows={2}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          autoFocus={autoFocus}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              (e.target as HTMLInputElement).blur();
              onCommit?.();
            }
          }}
          autoFocus={autoFocus}
          inputMode={inputMode}
          autoComplete={autoComplete ?? "off"}
          autoCapitalize="sentences"
        />
      )}
    </div>
  );
}

export function ComboRow({
  title,
  subtitle,
  value,
  options,
  onChange,
}: {
  title: string;
  subtitle?: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <label className="row activatable" htmlFor={id}>
      <span className="titles">
        <span className="title">{title}</span>
        {subtitle && <span className="subtitle">{subtitle}</span>}
      </span>
      <span className="suffix">
        <select id={id} className="combo-select" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

/** AdwDialog: centred on wide screens, a bottom sheet on phones. */
export function Dialog({
  title,
  onClose,
  children,
  width = 440,
  start,
  end,
  sheet = true,
}: {
  title?: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  start?: ReactNode;
  end?: ReactNode;
  sheet?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div
      className={`dialog-scrim${sheet ? " sheet" : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} style={{ ["--dialog-w" as string]: `${width}px` }}>
        <div className="handle" />
        {title !== undefined && (
          <HeaderBar
            title={<WindowTitle title={title} />}
            start={start}
            end={end ?? <Button icon="close" variant="flat" circular title="Close" onClick={onClose} />}
          />
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** AdwAlertDialog */
export function AlertDialog({
  heading,
  body,
  cancelLabel = "Cancel",
  confirmLabel,
  tone = "suggested",
  onCancel,
  onConfirm,
}: {
  heading: string;
  body?: ReactNode;
  cancelLabel?: string;
  confirmLabel: string;
  tone?: "suggested" | "destructive";
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog onClose={onCancel} width={360} sheet={false}>
      <div className="alert">
        <div className="alert-body">
          <h2 className="title-2">{heading}</h2>
          {body && <p>{body}</p>}
        </div>
        <div className="alert-actions">
          <Button label={cancelLabel} onClick={onCancel} />
          <Button label={confirmLabel} variant={tone} onClick={onConfirm} autoFocus />
        </div>
      </div>
    </Dialog>
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName | string;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

/** GtkMenuButton with a popover menu. */
export function MenuButton({
  icon = "more",
  title = "Menu",
  items,
  align = "right",
  variant = "flat",
}: {
  icon?: IconName | string;
  title?: string;
  items: (MenuItem | false | null | undefined)[];
  align?: "left" | "right";
  variant?: Variant;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const visible = items.filter(Boolean) as MenuItem[];
  return (
    <div className="menu-anchor" ref={ref}>
      <Button icon={icon} variant={variant} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className={`popover${align === "left" ? " left" : ""}`} role="menu">
          {visible.map((item, i) => (
            <div key={`${item.label}-${i}`}>
              {item.separatorBefore && i > 0 && <hr />}
              <button
                type="button"
                role="menuitem"
                className={item.destructive ? "destructive" : undefined}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                {item.icon && <Icon name={item.icon} />}
                {item.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ViewSwitcher<T extends string>({
  value,
  onChange,
  items,
  bar,
}: {
  value: T;
  onChange: (value: T) => void;
  items: { value: T; label: string; icon: IconName | string }[];
  bar?: boolean;
}) {
  return (
    <div className={bar ? "view-switcher-bar" : "view-switcher"} role="tablist">
      {items.map((item) => (
        <button key={item.value} type="button" role="tab" aria-selected={item.value === value} onClick={() => onChange(item.value)}>
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
