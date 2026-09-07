import { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

/**
 * A filled grey box rather than an outlined one, after Spotify: the field is the only
 * lit thing on a black screen, so it reads as the place to type without needing a label.
 * It lightens on focus, which is the whole focus indicator — hence no outline reset
 * without a replacement.
 */
export function TextField({ style, ...rest }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor="#A0A0A0"
      selectionColor="#fff"
      {...rest}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={[styles.field, webOutlineReset, focused && styles.focused, style]}
    />
  );
}

/** Same field with the reveal toggle Spotify puts inside it. */
export function PasswordField(props: TextInputProps) {
  const [shown, setShown] = useState(false);
  return (
    <View>
      <TextField
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoComplete="new-password"
        style={styles.withToggle}
        {...props}
      />
      <Pressable
        onPress={() => setShown((s) => !s)}
        accessibilityRole="button"
        accessibilityLabel={shown ? 'Hide password' : 'Show password'}
        hitSlop={12}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
      >
        <Eye off={!shown} />
      </Pressable>
    </View>
  );
}

function Eye({ off }: { off: boolean }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M1.8 12S5.6 5.6 12 5.6 22.2 12 22.2 12 18.4 18.4 12 18.4 1.8 12 1.8 12Z"
        stroke="#fff"
        strokeWidth={1.7}
        fill="none"
      />
      <Circle cx={12} cy={12} r={3.1} stroke="#fff" strokeWidth={1.7} fill="none" />
      {off ? <Line x1={3.5} y1={20.5} x2={20.5} y2={3.5} stroke="#fff" strokeWidth={1.7} /> : null}
    </Svg>
  );
}

/** react-native-web accepts CSS outline properties that React Native's types do not. */
const webOutlineReset =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

const styles = StyleSheet.create({
  field: {
    height: 56,
    borderRadius: 4,
    backgroundColor: '#333333',
    paddingHorizontal: 14,
    fontSize: 16,
    color: '#fff',
  },
  focused: { backgroundColor: '#575757' },
  withToggle: { paddingRight: 52 },
  toggle: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
