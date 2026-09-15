import { Image } from 'expo-image';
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

const styles = StyleSheet.create({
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
