import { isConfirmShortcut } from "../interaction-contract";
import type { ReactNode } from "react";
import { Menu } from "@base-ui/react/menu";
import { Dialog } from "@base-ui/react/dialog";
import { PreviewCard } from "@base-ui/react/preview-card";
import { Toaster, toast } from "sonner";
import { Button, Icon } from "./primitives";
import type { PodsIconName } from "../../theme/icons";
type Action = {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
};
type Radio = { value: string; label: string; disabled?: boolean };
export function DropdownMenu({
  label,
  actions,
  radio,
}: {
  label: string;
  actions?: readonly Action[];
  radio?: {
    value: string;
    onChange: (value: string) => void;
    items: readonly Radio[];
  };
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        data-slot="dropdown-menu-trigger"
        className="control button pods-variant-outline pods-size-28"
      >
        {label}
        <Icon name="chevronDown" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4}>
          <Menu.Popup data-slot="dropdown-menu-content" className="popup">
            {actions?.map((a) => (
              <Menu.Item
                data-slot="dropdown-menu-item"
                key={a.id}
                className="menu-item"
                disabled={a.disabled}
                onClick={a.onSelect}
              >
                {a.label}
              </Menu.Item>
            ))}
            {actions?.length && radio ? (
              <Menu.Separator
                data-slot="dropdown-menu-separator"
                className="menu-divider"
              />
            ) : null}
            {radio && (
              <Menu.RadioGroup
                data-slot="dropdown-menu-radio-group"
                value={radio.value}
                onValueChange={radio.onChange}
              >
                {radio.items.map((r) => (
                  <Menu.RadioItem
                    data-slot="dropdown-menu-radio-item"
                    key={r.value}
                    value={r.value}
                    className="menu-item"
                    disabled={r.disabled}
                  >
                    {r.label}
                    <Menu.RadioItemIndicator data-slot="dropdown-menu-radio-item-indicator">
                      <Icon name="check" />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
export function Modal({
  trigger,
  title,
  description,
  open,
  onOpenChange,
  children,
  confirm,
  submitting = false,
  error,
  icon,
  hideTrigger = false,
  quiet = false,
  dismissLabel = "Cancel",
}: {
  icon?: PodsIconName;
  hideTrigger?: boolean;
  quiet?: boolean;
  dismissLabel?: string;
  trigger: string;
  title: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  confirm?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    shortcut?: boolean;
  };
  submitting?: boolean;
  error?: string;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      disablePointerDismissal={submitting}
    >
      {!hideTrigger && (
        <Dialog.Trigger
          data-slot="dialog-trigger"
          className={
            icon
              ? "control button pods-variant-ghost pods-size-28 icon-button"
              : `control button pods-variant-${quiet ? "ghost" : "outline"} pods-size-28`
          }
          aria-label={icon ? trigger : undefined}
          title={icon ? trigger : undefined}
        >
          {icon ? <Icon name={icon} /> : trigger}
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Backdrop
          data-slot="dialog-overlay"
          className="dialog-backdrop"
        />
        <Dialog.Popup
          data-slot="dialog-content"
          className="dialog"
          onKeyDown={(event) => {
            if (confirm?.shortcut && isConfirmShortcut(event)) {
              event.preventDefault();
              event.stopPropagation();
              if (!submitting && !confirm.disabled) confirm.onClick();
            }
          }}
        >
          <div data-slot="dialog-header" className="dialog-header">
            <Dialog.Title data-slot="dialog-title">{title}</Dialog.Title>
            <Dialog.Close
              data-slot="dialog-close"
              className="control button pods-variant-ghost pods-size-28 icon-button"
              aria-label="Close dialog"
              disabled={submitting}
            >
              <Icon name="x" />
            </Dialog.Close>
          </div>
          <Dialog.Description data-slot="dialog-description">
            {description}
          </Dialog.Description>
          <div className="dialog-body">
            {children}
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div data-slot="dialog-footer" className="row dialog-footer">
            <Dialog.Close
              data-slot="dialog-close"
              className="control button pods-variant-outline pods-size-28"
              disabled={submitting}
            >
              {dismissLabel}
            </Dialog.Close>
            {confirm && (
              <Button
                variant="default"
                loading={submitting}
                disabled={confirm.disabled}
                onClick={confirm.onClick}
              >
                {confirm.label}
              </Button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function HoverCard({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <PreviewCard.Root>
      <PreviewCard.Trigger
        data-slot="hover-card-trigger"
        className="preview-link"
        href={href}
        delay={300}
      >
        {label}
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner sideOffset={6}>
          <PreviewCard.Popup
            data-slot="hover-card-content"
            className="popup preview-card"
          >
            {children}
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
}
export function notifyInfo(message: string) {
  return toast.info(message);
}
export function notifyError(message: string) {
  return toast.error(message);
}
export function notifyUndo(message: string, onUndo: () => void) {
  return toast(message, {
    duration: 8000,
    action: { label: "Undo", onClick: onUndo },
  });
}
export function ToastHost() {
  return (
    <Toaster
      className="toaster"
      theme="dark"
      icons={{
        success: <Icon name="check" />,
        error: <Icon name="circleAlert" />,
        info: <Icon name="help" />,
        warning: <Icon name="alert" />,
        loading: <Icon name="loader" />,
      }}
    />
  );
}
