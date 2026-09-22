import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { useDesktop } from '@/lib/desktop';
import { humanError } from '@/lib/errors';
import {
  catalogPage,
  markWatched,
  removeFromLibrary,
  searchCatalog,
  type CatalogMovie,
} from '@/lib/library';
import { DesktopGround, DesktopMark } from '@/ui/FormStep';
import { POSTER_RATIO } from '@/ui/poster';

/**
 * The last setup step: mark what you have already seen, so the app does not spend its
 * first three suggestions on movies you watched years ago.
 *
 * Modelled on Spotify's "choose 3 or more artists" screen, at Adam's direction — a
 * searchable grid that multi-selects, the same shape as our own services screen. Two
 * things are deliberately NOT Spotify's:
 *
 *   - TILES ARE POSTERS AT 1.4, NOT CIRCLES. A circle suits an artist photograph. A
 *     poster carries the title, and cropping it round throws away the thing that lets
 *     someone recognise the movie at 110pt.
 *   - THERE IS NO MINIMUM. Spotify demands three. Adam's call is a Skip instead, matching
 *     the services screen: someone who genuinely recognises nothing should not be trapped
 *     on the last screen of setup.
 *
 * ⚠ THIS SCREEN DOES NOT USE `FormStep`, and that is deliberate. FormStep puts its
 * children — and its Next button — inside a ScrollView. That is right for three fields
 * and wrong for a 2,900-movie grid: a FlatList nested in a ScrollView of the same
 * orientation loses its virtualisation, and the action would sit below every poster
 * rather than staying put. So this borrows FormStep's header chrome and button styling
 * and owns its own scrolling.
 */

const PAGE = 12;
const GUTTER = 8;
const ROW_GAP = 14;
const COLS = 3;
/**
 * Desktop: the grid sits in a centred column, as the card steps before it do, and gains
 * columns rather than stretching three posters across a monitor.
 */
const DESKTOP_COLS = 6;
const DESKTOP_COLUMN_MAX = 1040;
/** One screen of tiles plus some. Small enough that the first paint is quick. */
const BATCH = 60;
const SEARCH_DEBOUNCE_MS = 220;

export default function SeenScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const { session } = useAuth();
  const userId = session?.user.id;

  const [browse, setBrowse] = useState<CatalogMovie[]>([]);
  const [results, setResults] = useState<CatalogMovie[] | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Map<string, CatalogMovie>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Guards a second page request while one is in flight. A ref rather than state because
  // onEndReached fires again before a setState has landed.
  const fetching = useRef(false);

  /**
   * The first page is its own effect, and every setState in it happens inside `.then()`
   * — the shape services.tsx uses. Calling `loadMore` here instead would setState
   * synchronously in an effect body, which is both a lint error and a cascading render.
   */
  useEffect(() => {
    let cancelled = false;
    catalogPage(0, BATCH)
      .then((rows) => {
        if (cancelled) return;
        setBrowse(rows);
        if (rows.length < BATCH) setExhausted(true);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(humanError(e, 'Could not load movies.'));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Appends. Only ever called from onEndReached, which is an event, not an effect. */
  const loadMore = useCallback(async () => {
    if (fetching.current || exhausted || loading) return;
    fetching.current = true;
    setLoadingMore(true);
    try {
      const next = await catalogPage(browse.length, BATCH);
      if (next.length < BATCH) setExhausted(true);
      setBrowse((prev) => [...prev, ...next]);
    } catch (e) {
      setError(humanError(e, 'Could not load more movies.'));
    } finally {
      fetching.current = false;
      setLoadingMore(false);
    }
  }, [browse.length, exhausted, loading]);

  // Search runs against the WHOLE catalog, not the user's services — Adam's call, and the
  // same scope `searchCatalog` already uses for the Library.
  useEffect(() => {
    const term = query.trim();
    // Clearing is done by the input's own handler, not here: setting state synchronously
    // in an effect body cascades a render, and `searching` below already decides which
    // list is on screen.
    if (term.length < 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      searchCatalog(term, 60)
        .then((rows) => {
          if (!cancelled) setResults(rows);
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(humanError(e, 'Search failed.'));
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  /**
   * Written on tap, not on Done, so backing out of setup keeps what was already marked —
   * the services screen's rule, for the same reason.
   *
   * Deselecting calls `removeFromLibrary`, which is a plain delete and writes NO
   * suppression row. That is what makes a mis-tap free: the movie goes straight back into
   * the pool rather than being quietly banned.
   */
  async function toggle(movie: CatalogMovie) {
    if (!userId) return;
    const adding = !chosen.has(movie.id);
    const next = new Map(chosen);
    if (adding) next.set(movie.id, movie);
    else next.delete(movie.id);
    setChosen(next);
    setError(null);

    try {
      if (adding) await markWatched(userId, movie.id);
      else await removeFromLibrary(userId, movie.id);
    } catch (e) {
      setChosen(chosen); // put the tile back the way it was
      setError(humanError(e, 'Could not save. Try again.'));
    }
  }

  // The derived flag, rather than "results !== null", decides which list is on screen —
  // so a stale result set from a previous term can never show under a cleared search box.
  const searching = query.trim().length >= 2;
  const showing = searching ? (results ?? []) : browse;
  const cols = desktop ? DESKTOP_COLS : COLS;
  const column = desktop ? Math.min(width - 96, DESKTOP_COLUMN_MAX) : width;
  // Centring goes in the content padding, never on a parent: see the frame note below.
  const side = (width - column) / 2;
  const posterWidth = (column - PAGE * 2 - GUTTER * (cols - 1)) / cols;
  const none = chosen.size === 0;
  const actionHeight = 52 + 18 + Math.max(insets.bottom, 12);

  function onDone() {
    // Nothing was added, so there is nothing to confirm. Skipping still earns /ready —
    // services was completed, which is what that screen is the payoff for.
    if (none) {
      router.replace('/ready');
      return;
    }
    setConfirming(true);
  }

  const back = (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/services'))}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      hitSlop={16}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}
    >
      <View style={styles.chevron} />
    </Pressable>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {desktop ? <DesktopGround /> : null}

      {/* FormStep's header, matched deliberately so this reads as the same flow. The
          floor rather than the bare inset is the top-inset trap — insets.top is 0 on web
          and inside a Modal. On desktop it moves into the list header, as the card
          steps carry it inside the card. */}
      {desktop ? null : (
        <View style={[styles.header, { paddingTop: Math.max(insets.top + 16, 40) }]}>
          {back}
          <Text style={styles.headerTitle}>About you</Text>
          <View style={styles.back} />
        </View>
      )}

      {/*
        ⚠ THE LIST IS FULL WIDTH AND ITS PADDING LIVES IN contentContainerStyle. Putting
        that padding on a parent shrinks the scroller's FRAME, and a ScrollView clips to
        its frame — which is what cut the checkmark off the right-hand column of the
        services grid and took three attempts to find. The badge overhangs a tile by 6pt
        against 12pt of content padding, so it clears both the content box and the frame.
      */}
      <FlatList
        // FlatList cannot change numColumns in place; crossing the breakpoint remounts it.
        key={cols}
        data={showing}
        keyExtractor={(m) => m.id}
        numColumns={cols}
        columnWrapperStyle={styles.row}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: PAGE + side, paddingBottom: actionHeight + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={() => {
          if (!searching) void loadMore();
        }}
        onEndReachedThreshold={1.2}
        initialNumToRender={18}
        windowSize={7}
        removeClippedSubviews={false}
        ListHeaderComponent={
          <View style={[styles.listHeader, desktop && desk.listHeader]}>
            {desktop ? (
              <>
                <View style={desk.mark}>
                  <DesktopMark />
                </View>
                <View style={desk.eyebrow}>
                  {back}
                  <Text style={desk.eyebrowTitle}>About you</Text>
                </View>
              </>
            ) : null}
            <Text accessibilityRole="header" style={[styles.question, desktop && desk.question]}>
              Which of these have you seen?
            </Text>
            <Text style={styles.helper}>
              We&rsquo;ll keep them out of tonight&rsquo;s suggestions.
            </Text>

            <TextInput
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                if (t.trim().length < 2) setResults(null);
              }}
              placeholder="Search all movies"
              placeholderTextColor="#8A8A8E"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Search movies"
              style={styles.search}
            />

            {error ? (
              <Text accessibilityLiveRegion="polite" style={styles.error}>
                {error}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.empty}>
              <ActivityIndicator color="#8A8A8E" />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {searching
                  ? `Nothing matching “${query.trim()}”.`
                  : 'No movies to show.'}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          loadingMore && !searching ? (
            <View style={styles.footer}>
              <ActivityIndicator color="#8A8A8E" />
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <MovieTile
            movie={item}
            width={posterWidth}
            selected={chosen.has(item.id)}
            onPress={() => void toggle(item)}
          />
        )}
      />

      {/* Pinned, not scrolled to. With 2,900 posters above it, a button at the end of the
          content is a button nobody reaches. */}
      <View
        style={[
          styles.action,
          desktop && desk.action,
          { paddingBottom: Math.max(insets.bottom, desktop ? 28 : 12) },
        ]}
      >
        {/* On desktop the ground is a gradient, so a solid bar would cut a black strip
            across it. The posters fade out under the button instead. */}
        {desktop ? (
          <LinearGradient
            colors={['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.92)']}
            locations={[0, 0.5]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel={none ? 'Skip' : 'Done'}
          style={({ pressed }) => [
            styles.next,
            desktop && desk.next,
            none ? styles.nextOutline : styles.nextOn,
            pressed && styles.pressed,
          ]}
        >
          <Text style={none ? styles.nextLabelOutline : styles.nextLabelOn}>
            {none ? 'Skip' : `Done${chosen.size ? ` (${chosen.size})` : ''}`}
          </Text>
        </Pressable>
      </View>

      {confirming ? (
        <AddedConfirmation
          posters={[...chosen.values()]}
          onDone={() => router.replace('/ready')}
        />
      ) : null}
    </View>
  );
}

function MovieTile({
  movie,
  width,
  selected,
  onPress,
}: {
  movie: CatalogMovie;
  width: number;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      aria-checked={selected}
      accessibilityLabel={
        movie.releaseYear ? `${movie.title}, ${movie.releaseYear}` : movie.title
      }
      // No borderRadius here: this is the unclipped box the badge is positioned against,
      // the same split ServiceGrid had to make.
      style={[styles.tileWrap, { width }]}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.poster,
              { width, height: width * POSTER_RATIO },
              selected && styles.posterSelected,
              pressed && styles.posterPressed,
            ]}
          >
            {movie.posterUrl ? (
              <Image
                source={{ uri: movie.posterUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={180}
                accessible={false}
              />
            ) : (
              // The catalog sometimes has no usable poster. A typographic card rather
              // than a "missing image" box: announcing the failure is what makes a tile
              // read as broken.
              <View style={styles.noArt}>
                <Text style={styles.noArtTitle} numberOfLines={4}>
                  {movie.title}
                </Text>
              </View>
            )}
            {selected ? <View style={styles.scrim} /> : null}
          </View>

          {selected ? (
            <View style={styles.badge}>
              <View style={styles.tick} />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

/**
 * The beat between choosing and the done screen. Adam asked for Spotify's confirmation
 * moment with our own words: the app already says "Added to your library" when a poster
 * flies into the Library tab in Flow 5, and using a second phrase for the same event
 * would be the app speaking two languages.
 */
function AddedConfirmation({
  posters,
  onDone,
}: {
  posters: CatalogMovie[];
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const enter = useSharedValue(0);
  /**
   * The label has its OWN shared value, driven from the effect.
   *
   * ⚠ DO NOT PUT `withDelay`/`withTiming` BACK INSIDE `useAnimatedStyle`. That was the
   * first version and it is why the text never appeared: the style block re-runs on every
   * frame that `enter` changes, and each run started a fresh delayed animation toward
   * whatever `enter` happened to be. The delay kept restarting, so the opacity never
   * settled at 1 before the screen navigated away. An animated style should READ shared
   * values, not start animations.
   */
  const label = useSharedValue(0);
  const shown = posters.slice(0, 5);

  useEffect(() => {
    if (reduceMotion) {
      enter.value = 1;
      label.value = 1;
    } else {
      enter.value = withSpring(1, { damping: 15, stiffness: 120 });
      label.value = withDelay(
        340,
        withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }),
      );
    }
    // Long enough to read the line and see the posters settle. Adam's call after the
    // first pass went by too fast.
    const t = setTimeout(onDone, reduceMotion ? 1600 : 2900);
    return () => clearTimeout(t);
  }, [enter, label, reduceMotion, onDone]);

  const labelStyle = useAnimatedStyle(() => ({
    opacity: label.value,
    transform: [{ translateY: (1 - label.value) * 10 }],
  }));

  return (
    <View style={styles.confirm} accessibilityLiveRegion="polite">
      <View style={styles.fan}>
        {shown.map((m, i) => (
          <FannedPoster
            key={m.id}
            movie={m}
            index={i}
            count={shown.length}
            enter={enter}
            reduceMotion={reduceMotion}
          />
        ))}
      </View>
      <Animated.Text accessibilityRole="header" style={[styles.confirmText, labelStyle]}>
        Added to your library
      </Animated.Text>
    </View>
  );
}

function FannedPoster({
  movie,
  index,
  count,
  enter,
  reduceMotion,
}: {
  movie: CatalogMovie;
  index: number;
  count: number;
  enter: SharedValue<number>;
  reduceMotion: boolean;
}) {
  // Fanned from the middle outwards, the way a hand of cards sits.
  const offset = index - (count - 1) / 2;
  // Static: it never animates, and zIndex inside an animated style is not reliably
  // applied on every platform.
  const depth = count - Math.abs(offset);
  const style = useAnimatedStyle(() => {
    const t = enter.value;
    return {
      transform: [
        { translateX: offset * 44 * t },
        { rotate: `${reduceMotion ? 0 : offset * 5 * t}deg` },
        { scale: 0.9 + 0.1 * t },
      ],
      opacity: t,
    };
  });

  return (
    <Animated.View style={[styles.fanCard, { zIndex: depth }, style]}>
      {movie.posterUrl ? (
        <Image
          source={{ uri: movie.posterUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          accessible={false}
        />
      ) : (
        <View style={styles.noArt}>
          <Text style={styles.noArtTitle} numberOfLines={3}>
            {movie.title}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

const FAN_W = 78;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chevron: {
    width: 12,
    height: 12,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#fff',
    transform: [{ rotate: '45deg' }],
    marginLeft: 4,
  },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '600' },
  pressed: { opacity: 0.6 },

  content: { paddingHorizontal: PAGE },
  listHeader: { paddingTop: 12, paddingBottom: 16 },
  question: {
    color: '#fff',
    fontSize: 27,
    fontWeight: '600',
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  // FormStep's own helper treatment, so every subtitle in onboarding matches.
  helper: { color: '#fff', fontSize: 13.5, marginBottom: 16 },
  search: {
    height: 46,
    borderRadius: 10,
    backgroundColor: '#1A1A1A',
    paddingHorizontal: 14,
    color: '#fff',
    fontSize: 15.5,
  },
  error: { color: '#F0836F', fontSize: 13.5, marginTop: 10 },

  row: { gap: GUTTER, marginBottom: ROW_GAP },
  tileWrap: { overflow: 'visible' },
  poster: {
    borderRadius: 6,
    backgroundColor: '#1A1A1A',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  posterSelected: { borderColor: '#FFFFFF' },
  posterPressed: { opacity: 0.75 },
  // Dims a chosen poster so the white badge reads against pale art as well as dark.
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  noArt: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, padding: 8, justifyContent: 'flex-end' },
  noArtTitle: { color: '#fff', fontSize: 12.5, fontWeight: '600' },

  // ⚠ The overhang must stay SMALLER than `content.paddingHorizontal` (12). At 6 it
  // clears by 6pt. This is the services-grid bug; do not enlarge it without moving that.
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    width: 10,
    height: 6,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#000',
    transform: [{ rotate: '-45deg' }],
    marginTop: -3,
  },

  empty: { paddingTop: 40, alignItems: 'center' },
  emptyText: { color: '#9A9AA5', fontSize: 15 },
  footer: { paddingVertical: 20 },

  action: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: PAGE + 4,
    paddingTop: 12,
    backgroundColor: '#000',
  },
  next: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  nextOn: { backgroundColor: '#fff' },
  nextOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  nextLabelOn: { color: '#000', fontSize: 16, fontWeight: '600' },
  nextLabelOutline: { color: '#fff', fontSize: 16, fontWeight: '600' },

  confirm: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fan: {
    height: FAN_W * POSTER_RATIO,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fanCard: {
    position: 'absolute',
    width: FAN_W,
    height: FAN_W * POSTER_RATIO,
    borderRadius: 6,
    backgroundColor: '#1A1A1A',
    overflow: 'hidden',
  },
  confirmText: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.2,
    marginTop: 34,
  },
});

const desk = StyleSheet.create({
  listHeader: { paddingTop: 48 },
  mark: { alignItems: 'center', marginBottom: 36 },
  // Same header row the desktop cards carry: back chevron, then the step's name in gray.
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: -12, marginBottom: 18 },
  eyebrowTitle: { color: '#B3B3B3', fontSize: 15, fontWeight: '600' },
  question: { fontSize: 28 },
  action: { backgroundColor: 'transparent', paddingTop: 48, alignItems: 'center' },
  next: { width: '100%', maxWidth: 380 },
});
