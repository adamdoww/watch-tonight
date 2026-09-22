import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

/**
 * The welcome screen's background: a wall of real poster art, angled and bled off every
 * edge.
 *
 * WHY IT REPLACED A SINGLE PHOTOGRAPH. `welcome-screen.jpg` was a photo of physical
 * posters — Bond, The Matrix, The Godfather — at 3024x4032 and **4.9 MB**, used as the front
 * door of a commercial app. Two problems: it was somebody else's photograph of somebody
 * else's art, and it was more pixels than a 4K television for a background nobody looks at
 * directly. THE LIST #14.
 *
 * This is 21 posters at 360px WebP, **496 KB for the whole wall**, and every one of them is
 * a rendition the app is already licensed to display. That is a better rights position than
 * the photo rather than a clean one — the posters remain studio art, and Adam made that call
 * knowingly, the same call he already made for the website's poster rail.
 *
 * ⚠ THE IMAGES ARE GITIGNORED. Same rule as `site/posters/`: the repo is public and the art
 * is licensed for display, not redistribution. A fresh clone renders an empty wall until
 * `npm run assets:welcome` has run. The require() list below is static because Metro cannot
 * resolve a dynamic require — so adding a poster means editing this array AND the WALL array
 * in scripts/fetch-welcome-posters.ts, and they have to agree.
 *
 * WHY A TYPOGRAPHIC WALL WAS BUILT FIRST AND REJECTED. The obvious rights-free answer is the
 * app's own PosterFallback treatment tiled into a grid — poster-shaped cards with the title
 * set large. It was built, rendered and put in front of Adam, and his verdict was the right
 * one: *"that is boring to look at. the welcome screen should get the user excited to use the
 * app."* Colour, faces and art direction are the whole job of this screen. Do not re-propose
 * the typographic version as a way of removing the licensing question; it does not do what
 * this screen is for.
 */

/**
 * Static because Metro resolves `require` at build time. Order is the lay-out order, so
 * adjacent entries should differ in tone — a run of three dark posters reads as a hole.
 *
 * A missing file here is a build error rather than a blank tile, which is deliberate: it
 * fails loudly at the person who forgot `npm run assets:welcome`, not quietly at a user.
 */
const POSTERS = [
  require('@/assets/images/welcome/the-dark-knight.webp'),
  require('@/assets/images/welcome/spider-man-into-the-spider-verse.webp'),
  require('@/assets/images/welcome/dune-part-two.webp'),
  require('@/assets/images/welcome/coco.webp'),
  require('@/assets/images/welcome/mad-max-fury-road.webp'),
  require('@/assets/images/welcome/blade-runner-2049.webp'),
  require('@/assets/images/welcome/spirited-away.webp'),
  require('@/assets/images/welcome/the-grand-budapest-hotel.webp'),
  require('@/assets/images/welcome/jurassic-park.webp'),
  require('@/assets/images/welcome/pulp-fiction.webp'),
  require('@/assets/images/welcome/wall-e.webp'),
  require('@/assets/images/welcome/interstellar.webp'),
  require('@/assets/images/welcome/alien.webp'),
  require('@/assets/images/welcome/la-la-land.webp'),
  require('@/assets/images/welcome/top-gun-maverick.webp'),
  require('@/assets/images/welcome/everything-everywhere-all-at-once.webp'),
  require('@/assets/images/welcome/get-out.webp'),
  require('@/assets/images/welcome/the-lion-king.webp'),
  require('@/assets/images/welcome/back-to-the-future.webp'),
  require('@/assets/images/welcome/inception.webp'),
  require('@/assets/images/welcome/the-matrix.webp'),
];

const COLS = 3;
const GAP = 8;
/**
 * 1.5, not the 1.4 every other grid in this app uses.
 *
 * The 1.4 elsewhere is a compromise that minimises CROPPING, because those tiles have to
 * identify a specific movie and clipping the lettering off "Interstellar" is a real defect.
 * Here nothing is being identified — the wall is texture, it is angled, and most of it is
 * behind a gradient. So the taller, more poster-like shape is the better choice.
 */
const RATIO = 1.5;
/** Bleeds past every edge so the rotation can never expose a corner of the ground. */
const OVERHANG = 56;
const ROTATE = '-4deg';
const SCALE = 1.14;

export function PosterWall() {
  const { width } = useWindowDimensions();
  const wallWidth = width + OVERHANG * 2;
  const tile = (wallWidth - GAP * (COLS - 1)) / COLS;

  return (
    <View style={styles.clip} pointerEvents="none">
      <View
        style={[
          styles.wall,
          { width: wallWidth, left: -OVERHANG, transform: [{ rotate: ROTATE }, { scale: SCALE }] },
        ]}
      >
        {POSTERS.map((src, i) => (
          <Image
            key={i}
            source={src}
            style={{ width: tile, height: tile * RATIO, borderRadius: 4 }}
            contentFit="cover"
            // No transition: they are all bundled, so they decode immediately and a fade
            // would be 21 separate fades on the first screen of the app.
            cachePolicy="memory-disk"
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        ))}
      </View>
    </View>
  );
}

const TILTED_COLS = 7;
const TILTED_GAP = 18;

/**
 * Past this width the composition stops growing and is pinned to the right, with plain
 * black filling the left. Scaled to a 2560 monitor, the near posters drew at ~550px from
 * 360px files and went visibly soft.
 */
const TILTED_MAX_FRAME = 1680;

/**
 * The desktop welcome's wall, after Disney+'s signed-out page: columns of posters across
 * the screen, the whole plane turned away in perspective so it recedes toward the headline,
 * fading to black behind the words.
 *
 * It starts near the LEFT edge, under the words, on purpose. Started where the fade ends,
 * its first column is a hard vertical line; started early, the fade swallows it. The fade
 * lives here rather than on the screen because it has to move with the wall once the
 * frame is capped.
 *
 * Alternate columns drop by half a tile, which is what stops it reading as a grid.
 *
 * Seven columns need more tiles than there are posters, so the numbering runs from the
 * RIGHT: the near columns, which are large and in full colour, never repeat a poster, and
 * the repeats land in the far columns under the fade.
 */
export function PosterWallTilted() {
  const { width, height } = useWindowDimensions();
  const frame = Math.min(width, TILTED_MAX_FRAME);
  const frameLeft = width - frame;
  const wallWidth = frame * 1.04;
  const tile = (wallWidth - TILTED_GAP * (TILTED_COLS - 1)) / TILTED_COLS;
  const pitch = tile * RATIO + TILTED_GAP;
  const rows = Math.ceil((height * 1.25) / pitch) + 1;

  return (
    <View style={[styles.clip, { backgroundColor: '#000' }]} pointerEvents="none">
      <View
        style={[
          styles.tilted,
          {
            left: frameLeft + frame * 0.06,
            top: -height * 0.25,
            width: wallWidth,
            gap: TILTED_GAP,
            transform: [{ perspective: 1200 }, { rotateY: '-34deg' }],
          },
        ]}
      >
        {Array.from({ length: TILTED_COLS }, (_, c) => (
          <View key={c} style={{ gap: TILTED_GAP, marginTop: c % 2 ? -pitch / 2 : 0 }}>
            {Array.from({ length: rows }, (_, r) => (
              <Image
                key={r}
                source={POSTERS[((TILTED_COLS - 1 - c) * rows + r) % POSTERS.length]}
                style={{ width: tile, height: tile * RATIO, borderRadius: 6 }}
                contentFit="cover"
                cachePolicy="memory-disk"
                accessible={false}
              />
            ))}
          </View>
        ))}
      </View>

      {/* Solid behind the words, gone by the middle of the wall. */}
      <View style={[styles.tiltedFill, { width: frameLeft }]} />
      <LinearGradient
        colors={['#000', 'rgba(0, 0, 0, 0.9)', 'rgba(0, 0, 0, 0.35)', 'rgba(0, 0, 0, 0)']}
        locations={[0, 0.34, 0.56, 0.78]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.tiltedFade, { left: frameLeft, width: frame }]}
      />
      <LinearGradient
        colors={['rgba(0, 0, 0, 0.55)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.7)']}
        locations={[0, 0.2, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tilted: { position: 'absolute', flexDirection: 'row' },
  tiltedFill: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: '#000' },
  tiltedFade: { position: 'absolute', top: 0, bottom: 0 },
  clip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
    backgroundColor: '#121212',
  },
  wall: {
    position: 'absolute',
    // Starts above the screen so the first row is already cut off — a wall that begins with
    // a clean row of tops reads as a grid, not as a wall that carries on past the frame.
    top: -110,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
  },
});
