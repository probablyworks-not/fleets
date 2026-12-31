import type { ReactNode, ComponentProps } from "react";
import { RegistryButton } from "./ui/registry";
import { Tooltip } from "@base-ui/react/tooltip";
import { podsIconGeometry, podsIconPath } from "../../theme/icons";
import type { PodsIconName } from "../../theme/icons";

export function Icon({
  name,
  size = 14,
}: {
  name: PodsIconName;
  size?: number;
}) {
  return (
    <svg
      {...podsIconGeometry}
      width={size}
      height={size}
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d={podsIconPath(name)} />
    </svg>
  );
}
type ButtonProps = Omit<ComponentProps<typeof RegistryButton>, "className"> & {
  variant?: "default" | "outline" | "ghost" | "destructive";
  size?: 20 | 24 | 28;
  loading?: boolean;
  className?: string;
};
export function Button({
  variant = "outline",
  size = 28,
  loading = false,
  children,
  className = "",
  disabled,
  ...props
}: ButtonProps) {
  return (
    <RegistryButton
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`control button pods-variant-${variant} pods-size-${size} ${className}`}
    >
      <span className={loading ? "button-content loading" : "button-content"}>
        {children}
      </span>
      {loading && (
        <span className="button-spinner" aria-hidden="true">
          <Icon name="loader" />
        </span>
      )}
    </RegistryButton>
  );
}
export function IconButton({
  name,
  label,
  onClick,
  disabled,
}: {
  name: PodsIconName;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        data-slot="tooltip-trigger"
        render={
          <Button
            variant="ghost"
            aria-label={label}
            className="icon-button"
            onClick={onClick}
            disabled={disabled}
          />
        }
      >
        <Icon name={name} />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup data-slot="tooltip-content" className="tip">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="sample-card" id={id}>
      <h2>{title}</h2>
      <div className="samples">{children}</div>
    </section>
  );
}
