import { useId } from "react";
import type { ComponentProps } from "react";
import { Select } from "@base-ui/react/select";
import { Checkbox } from "@base-ui/react/checkbox";
import { Switch } from "@base-ui/react/switch";
import { Icon } from "./primitives";
import { RegistryInput, RegistryTextarea } from "./ui/registry";

type SharedField = { label: string; error?: string };
type InputProps = SharedField &
  Omit<
    ComponentProps<"input">,
    "id" | "className" | "aria-invalid" | "aria-describedby"
  >;
export function InputField({ label, error, ...props }: InputProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <RegistryInput
        {...props}
        id={id}
        className="input"
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}
export function TextareaField({
  label,
  error,
  ...props
}: SharedField &
  Omit<
    ComponentProps<"textarea">,
    "id" | "className" | "aria-invalid" | "aria-describedby"
  >) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <RegistryTextarea
        {...props}
        id={id}
        className="input"
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}
export function SearchInput({ label, error, ...props }: InputProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="search" data-invalid={!!error || undefined}>
        <Icon name="search" />
        <RegistryInput
          {...props}
          id={id}
          type="search"
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
      </div>
      {error && (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}
export type SelectOption = { value: string; label: string; disabled?: boolean };
export function SelectField({
  label,
  value,
  onChange,
  options,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  disabled?: boolean;
}) {
  return (
    <div className="field">
      <span>{label}</span>
      <Select.Root
        value={value}
        disabled={disabled}
        items={options.map(({ value, label }) => ({ value, label }))}
        onValueChange={(v) => {
          if (typeof v === "string") onChange(v);
        }}
      >
        <Select.Trigger
          data-slot="select-trigger"
          className="control select-trigger"
          aria-label={label}
        >
          <Select.Value data-slot="select-value" />
          <Icon name="chevronDown" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner sideOffset={4}>
            <Select.Popup
              data-slot="select-content"
              className="popup select-popup"
            >
              <Select.ScrollUpArrow
                data-slot="select-scroll-up-button"
                className="select-scroll-arrow"
              >
                <Icon name="chevronDown" />
              </Select.ScrollUpArrow>
              <Select.List className="select-list">
                {options.map((o) => (
                  <Select.Item
                    data-slot="select-item"
                    className="menu-item"
                    value={o.value}
                    key={o.value}
                    disabled={o.disabled}
                  >
                    <Select.ItemText>{o.label}</Select.ItemText>
                    <Select.ItemIndicator>
                      <Icon name="check" />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.List>
              <Select.ScrollDownArrow
                data-slot="select-scroll-down-button"
                className="select-scroll-arrow"
              >
                <Icon name="chevronDown" />
              </Select.ScrollDownArrow>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
export function CheckField({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="check-label">
      <Checkbox.Root
        data-slot="checkbox"
        className="checkbox"
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      >
        <Checkbox.Indicator data-slot="checkbox-indicator">
          <Icon name="check" />
        </Checkbox.Indicator>
      </Checkbox.Root>
      <span>{label}</span>
    </label>
  );
}
export function SwitchField({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="check-label">
      <Switch.Root
        data-slot="switch"
        className="switch"
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      >
        <Switch.Thumb data-slot="switch-thumb" className="switch-thumb" />
      </Switch.Root>
      <span>{label}</span>
    </label>
  );
}

export function CheckboxList({
  label,
  items,
  values,
  onChange,
}: {
  label: string;
  items: readonly { id: string; label: string; disabled?: boolean }[];
  values: readonly string[];
  onChange: (values: string[]) => void;
}) {
  return (
    <fieldset className="checkbox-list">
      <legend>{label}</legend>
      {items.map((item) => (
        <CheckField
          key={item.id}
          label={item.label}
          checked={values.includes(item.id)}
          disabled={item.disabled}
          onChange={(checked) => {
            if (item.disabled) return;
            onChange(
              checked
                ? [...new Set([...values, item.id])]
                : values.filter((id) => id !== item.id),
            );
          }}
        />
      ))}
    </fieldset>
  );
}
