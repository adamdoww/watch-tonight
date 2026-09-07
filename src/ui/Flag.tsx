import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

/**
 * Drawn flags, never emoji — see the no-emoji rule in CLAUDE.md. Emoji flags look right
 * on a Mac and vanish into bare letters on Windows, which is exactly the inconsistency
 * the rule exists to prevent.
 *
 * Geometry is transcribed from the public-domain flag set at country-flag-icons, and
 * inlined rather than shipped as files: three flags come to under 2.5 KB of path data,
 * which is smaller than the asset plumbing needed to load them.
 */

const VIEW_BOX = '0 0 513 342';

const FLAGS: Record<string, ReactElement> = {
  IT: (
    <G>
      <Path fill="#F4F5F0" d="M0 0h513v342H0z" />
      <Path fill="#008C45" d="M0 0h171v342H0z" />
      <Path fill="#CD212A" d="M342 0h171v342H342z" />
    </G>
  ),
  GB: (
    <G>
      <G fill="#FFF">
        <Path d="M0 0h513v342H0z" />
        <Path d="M311.7 230 513 341.3v-31.5L369.3 230h-57.6zM200.3 111.3 0 0v31.5l143.7 79.8h56.6z" />
      </G>
      <G fill="#012169">
        <Path d="M393.8 230 513 295.7V230H393.8zm-82.1 0L513 341.3v-31.5L369.3 230h-57.6zm146.9 111.3-147-81.7v81.7h147zM90.3 230 0 280.2V230h90.3zm110 14.2v97.2H25.5l174.8-97.2zM118.2 111.3 0 45.6v65.7h118.2zm82.1 0L0 0v31.5l143.7 79.8h56.6zM53.4 0l147 81.7V0h-147zM421.7 111.3 513 61.1v50.2h-91.3zm-110-14.2V0h174.9L311.7 97.1z" />
      </G>
      <G fill="#c8102e">
        <Path d="M288 0h-64v138.7H0v64h224v138.7h64V202.7h224v-64H288V0z" />
        <Path d="M311.7 230 513 341.3v-31.5L369.3 230h-57.6zM143.7 230 0 309.9v31.5L200.3 230h-56.6zM200.3 111.3 0 0v31.5l143.7 79.8h56.6zM368.3 111.3 513 31.5V0L311.7 111.3h56.6z" />
      </G>
    </G>
  ),
  US: (
    <G>
      <Path fill="#FFF" d="M0 0h513v342H0z" />
      <G fill="#D80027">
        <Path d="M0 0h513v26.3H0zM0 52.6h513v26.3H0zM0 105.2h513v26.3H0zM0 157.8h513v26.3H0zM0 210.5h513v26.3H0zM0 263.1h513v26.3H0zM0 315.7h513V342H0z" />
      </G>
      <Path fill="#2E52B2" d="M0 0h256.5v184.1H0z" />
      <G fill="#FFF">
        <Path d="m47.8 138.9-4-12.8-4.4 12.8H26.2l10.7 7.7-4 12.8 10.9-7.9 10.6 7.9-4.1-12.8 10.9-7.7zM104.1 138.9l-4.1-12.8-4.2 12.8H82.6l10.7 7.7-4 12.8 10.7-7.9 10.8 7.9-4-12.8 10.7-7.7zM160.6 138.9l-4.3-12.8-4 12.8h-13.5l11 7.7-4.2 12.8 10.7-7.9 11 7.9-4.2-12.8 10.7-7.7zM216.8 138.9l-4-12.8-4.2 12.8h-13.3l10.8 7.7-4 12.8 10.7-7.9 10.8 7.9-4.3-12.8 11-7.7zM100 75.3l-4.2 12.8H82.6L93.3 96l-4 12.6 10.7-7.8 10.8 7.8-4-12.6 10.7-7.9h-13.4zM43.8 75.3l-4.4 12.8H26.2L36.9 96l-4 12.6 10.9-7.8 10.6 7.8L50.3 96l10.9-7.9H47.8zM156.3 75.3l-4 12.8h-13.5l11 7.9-4.2 12.6 10.7-7.8 11 7.8-4.2-12.6 10.7-7.9h-13.2zM212.8 75.3l-4.2 12.8h-13.3l10.8 7.9-4 12.6 10.7-7.8 10.8 7.8-4.3-12.6 11-7.9h-13.5zM43.8 24.7l-4.4 12.6H26.2l10.7 7.9-4 12.7L43.8 50l10.6 7.9-4.1-12.7 10.9-7.9H47.8zM100 24.7l-4.2 12.6H82.6l10.7 7.9-4 12.7L100 50l10.8 7.9-4-12.7 10.7-7.9h-13.4zM156.3 24.7l-4 12.6h-13.5l11 7.9-4.2 12.7 10.7-7.9 11 7.9-4.2-12.7 10.7-7.9h-13.2zM212.8 24.7l-4.2 12.6h-13.3l10.8 7.9-4 12.7 10.7-7.9 10.8 7.9-4.3-12.7 11-7.9h-13.5z" />
      </G>
    </G>
  ),
};

export function Flag({ code, width = 26 }: { code: string; width?: number }) {
  const art = FLAGS[code.toUpperCase()];
  // Exactly the artwork's own ratio, unrounded: rounding letterboxes the flag inside
  // its own frame.
  const height = (width * 342) / 513;

  return (
    <View style={[styles.frame, { width, height }]}>
      {art ? (
        <Svg width={width} height={height} viewBox={VIEW_BOX}>
          {art}
        </Svg>
      ) : (
        // A country whose flag has not been drawn yet. Deliberately not an emoji.
        <View style={styles.fallback}>
          <Text style={styles.code}>{code.toUpperCase()}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // No border: React Native lays children out inside the border box, so a 1px border
  // insets the flag on all four sides and it stops filling its frame. Rounded corners
  // and clipping only.
  frame: { borderRadius: 2, overflow: 'hidden' },
  fallback: { flex: 1, backgroundColor: '#3A3A3A', alignItems: 'center', justifyContent: 'center' },
  code: { color: '#DDD', fontSize: 9, fontWeight: '700' },
});
