import { createElement, useRef } from 'react';
import { View } from 'react-native';

import { SelectField } from './SelectField';

/**
 * Our own field, the browser's own calendar.
 *
 * Rendering `<input type="date">` directly looks like a browser control dropped into the
 * app — a serif "mm/dd/yyyy", a calendar glyph, none of it themeable. So the input is
 * kept off-screen purely as the thing that owns the picker, and showPicker() opens it
 * when our field is tapped. Same native calendar, none of its styling.
 *
 * Separate file rather than a Platform check: the native picker package has no web build,
 * and this way Metro never resolves it for web at all.
 */
export function DateField({
  value,
  onChange,
  label,
  placeholder,
  format,
}: {
  value: Date | null;
  onChange: (d: Date) => void;
  label: string;
  placeholder: string;
  format: (d: Date) => string;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  const pad = (n: number) => String(n).padStart(2, '0');
  const asInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const max = new Date();
  const min = new Date(max.getFullYear() - 120, 0, 1);

  function open() {
    const el = ref.current;
    if (!el) return;
    // showPicker is the supported way to open the calendar without showing the control.
    // Older browsers fall back to focusing it, which at least lets it be typed into.
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        /* not user-activated; fall through */
      }
    }
    el.focus();
  }

  return (
    <View>
      <SelectField
        accessibilityLabel={label}
        placeholder={placeholder}
        value={value ? format(value) : undefined}
        onPress={open}
      />
      {createElement('input', {
        ref,
        type: 'date',
        tabIndex: -1,
        'aria-hidden': true,
        value: value ? asInput(value) : '',
        max: asInput(max),
        min: asInput(min),
        onChange: (e: { target: { value: string } }) => {
          const [y, m, d] = e.target.value.split('-').map(Number);
          // Built from parts, not new Date(string), which parses as UTC and lands a day off.
          if (y && m && d) onChange(new Date(y, m - 1, d));
        },
        // Present enough to own a picker, invisible and unclickable itself.
        style: {
          position: 'absolute',
          bottom: 0,
          left: 20,
          width: 1,
          height: 1,
          opacity: 0,
          border: 'none',
          padding: 0,
          pointerEvents: 'none',
          colorScheme: 'dark',
        },
      })}
    </View>
  );
}
