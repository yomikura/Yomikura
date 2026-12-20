type PrivacyToggleProps = {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function PrivacyToggle({ id, label, hint, checked, disabled, onChange }: PrivacyToggleProps) {
  return <label className="yomi-preference-toggle">
    <span><strong id={id + "-label"}>{label}</strong><small id={id + "-hint"}>{hint}</small></span>
    <input type="checkbox" id={id} aria-labelledby={id + "-label"} aria-describedby={id + "-hint"}
      checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
  </label>;
}
