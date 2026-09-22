import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { desktopGutter, useDesktop } from '@/lib/desktop';
import { useAuth } from '@/lib/auth';
import { humanError } from '@/lib/errors';
import { beginConversion } from '@/lib/guest';
import {
  libraryMovies,
  markWatched,
  removeFromLibrary,
  searchCatalog,
  sortLibrary,
  type CatalogMovie,
  type LibraryMovie,
  type LibraryState,
} from '@/lib/library';
import { brand, ground } from '@/theme/colors';
import { POSTER_RATIO } from '@/ui/poster';
import { Toast, useToast } from '@/ui/Toast';
import {
  CheckCircleIcon,
  CloseIcon,
  InfoIcon,
  MinusCircleIcon,
  PlusCircleIcon,
  SearchIcon,
  TickIcon,
} from '@/ui/icons';

/**
 * The shelf of movies the user has actually watched, plus whatever is still pending a
 * "did you watch it?" answer from Flow 5.
 *
 * Built to Adam's reference — Netflix's home screen with the category rows taken out.
 * That leaves the part of Netflix that matters here: posters do all the identifying,
 * they run edge to edge, and the chrome floats over them rather than boxing them in.
 * Hence the tighter page padding than the rest of the app (12 against the usual 24) and
 * the blurred header the grid scrolls underneath, which is the same treatment the tab
 * bar already gives the bottom of every screen.
 *
 * Each tile carries an (i) in its top-right, as Netflix's own cards do, opening the
 * spec's menu of actions for that movie. It is absent on search results by design: the
 * actions are things you do to your library, and a catalog result is not in it yet.
 *
 * Adding, removing and settling a pending movie are wired, each behind a confirm in the
 * same panel and each announced by a toast. "Find a movie like this one" was removed
 * rather than left inert — see the note at the actions sheet for what bringing it back
 * needs. Opening a poster is Flow 1's detail view, also not built.
 */

const PAGE = 12;
const GUTTER = 8;
const ROW_GAP = 10;

/** Clearance for the floating tab bar, same figure the Tonight screen uses. */
const TAB_CLEARANCE = 120;

const TITLE_ROW = 44;
const CHIP_ROW = 34;

type Filter = 'all' | 'watched' | 'pending';
type Scope = 'catalog' | 'library';

/**
 * What the one modal is currently showing. `actions` is the menu; the other two are the
 * confirm, which is the same panel with a question in it.
 */
type SheetState =
  | { kind: 'actions'; movie: LibraryMovie }
  | { kind: 'remove'; movie: LibraryMovie }
  | { kind: 'add'; movie: CatalogMovie }
  | null;

export default function Library() {
  const desktop = useDesktop();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { session, isGuest } = useAuth();
  const userId = session?.user.id ?? null;

  const [movies, setMovies] = useState<LibraryMovie[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('catalog');
  const [results, setResults] = useState<CatalogMovie[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<SheetState>(null);
  const field = useRef<TextInput>(null);
  const { toast, announce } = useToast();

  /**
   * ⚠ THIS RUNS ON EVERY FOCUS, NOT ONLY ON MOUNT — see "The stale-tab trap" in CLAUDE.md.
   *
   * The library is changed from OUTSIDE this tab more often than from inside it: the
   * six-hour `PendingPrompt` is mounted on the app shell, and "Watch tonight" and "Seen
   * it" both live on the picks screen. A tab screen stays mounted, so a mount-only effect
   * kept showing the shelf as it was when the tab was FIRST opened — a movie watched
   * through the prompt did not appear here until the app was restarted.
   *
   * Found 2026-09-09 while fixing the identical defect on the Tonight screen. Adam had
   * not hit this one; the Tonight one is what he reported.
   */
  const everLoaded = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let active = true;
      libraryMovies(userId)
        .then((rows) => {
          if (!active) return;
          everLoaded.current = true;
          setMovies(rows);
          setError(null);
        })
        .catch((e: unknown) => {
          if (!active) return;
          /*
           * A failed RE-READ keeps whatever is already on the shelf. Now that this runs on
           * every focus, the old `setMovies([])` would blank a perfectly good grid because
           * one refresh happened to fail — worse than showing posters a few seconds stale.
           * Only a first load, with nothing to fall back on, shows the empty state.
           */
          if (everLoaded.current) return;
          setMovies([]);
          setError(humanError(e, 'Could not load your library.'));
        });
      return () => {
        active = false;
      };
    }, [userId]),
  );

  /** State by movie id, so a search result already in the library still shows its tag. */
  const states = useMemo(() => {
    const map = new Map<string, LibraryState>();
    for (const m of movies ?? []) map.set(m.id, m.state);
    return map;
  }, [movies]);

  const term = query.trim();

  // Catalog search is a round trip per keystroke without this. The library is already
  // in memory, so searching it needs no debounce and none is applied.
  useEffect(() => {
    if (!searching || scope !== 'catalog') return;
    if (term.length < 2) {
      setResults(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    const t = setTimeout(() => {
      searchCatalog(term)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [term, scope, searching]);

  const shown: (LibraryMovie | CatalogMovie)[] = useMemo(() => {
    if (searching) {
      if (term.length < 2) return [];
      if (scope === 'library') {
        const lower = term.toLowerCase();
        return (movies ?? []).filter((m) => m.title.toLowerCase().includes(lower));
      }
      return results ?? [];
    }
    const rows = movies ?? [];
    return filter === 'all' ? rows : rows.filter((m) => m.state === filter);
  }, [searching, term, scope, movies, results, filter]);

  // Desktop: six across in the app's content column, rather than three stretched posters.
  const cols = desktop ? DESK_COLS : 3;
  const page = desktop ? desktopGutter(width) : PAGE;
  const gap = desktop ? DESK_GUTTER : GUTTER;
  const posterWidth = (width - page * 2 - gap * (cols - 1)) / cols;
  const headerTop = desktop ? DESK_HEADER_TOP : insets.top + 6;
  const headerHeight = headerTop + TITLE_ROW + 8 + CHIP_ROW + 12;

  function closeSearch() {
    setSearching(false);
    setQuery('');
    setResults(null);
    setScope('catalog');
  }

  /*
   * All three writes are optimistic and share one failure rule: on error, re-read the
   * library so the grid matches the server again. The poster coming back, or failing to
   * appear, is the signal that the write did not take.
   */
  function resync() {
    if (!userId) return;
    libraryMovies(userId)
      .then(setMovies)
      .catch(() => {});
  }

  async function remove(movie: LibraryMovie) {
    if (!userId) return;
    setSheet(null);
    // Taken off the grid first, so the sheet closing and the poster going are one
    // movement rather than a pause and then a jump.
    setMovies((prev) => (prev ?? []).filter((m) => m.id !== movie.id));
    announce('Removed from your library', movie.posterUrl);
    try {
      await removeFromLibrary(userId, movie.id);
    } catch {
      resync();
    }
  }

  /** Flow 5's pending-to-watched, reached from the library rather than from the prompt. */
  async function watched(movie: LibraryMovie) {
    if (!userId) return;
    setSheet(null);
    const at = new Date().toISOString();
    setMovies((prev) =>
      sortLibrary(
        (prev ?? []).map((m) =>
          m.id === movie.id ? { ...m, state: 'watched' as const, stateChangedAt: at } : m,
        ),
      ),
    );
    try {
      await markWatched(userId, movie.id);
    } catch {
      resync();
    }
  }

  /**
   * Flow 3, Path A: marking something watched from search results. The catalog row
   * already carries everything the grid draws, so the movie can be put on the shelf
   * without re-reading it back.
   */
  async function add(movie: CatalogMovie) {
    if (!userId) return;
    setSheet(null);
    const at = new Date().toISOString();
    setMovies((prev) =>
      sortLibrary([
        ...(prev ?? []).filter((m) => m.id !== movie.id),
        { ...movie, state: 'watched' as const, stateChangedAt: at },
      ]),
    );
    announce('Added to your library', movie.posterUrl);
    try {
      await markWatched(userId, movie.id);
    } catch {
      resync();
    }
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <FlatList
        // FlatList cannot change numColumns in place; crossing the breakpoint remounts it.
        key={cols}
        data={shown}
        keyExtractor={(m) => m.id}
        numColumns={cols}
        columnWrapperStyle={desktop ? desk.row : styles.row}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: headerHeight + (desktop ? 24 : 10),
          paddingHorizontal: page,
          // No tab pill to clear on desktop, only air at the foot of the grid.
          paddingBottom: desktop ? 64 : insets.bottom + TAB_CLEARANCE,
        }}
        renderItem={({ item }) => {
          const held = 'state' in item ? item.state : states.get(item.id);
          return (
            <Poster
              movie={item}
              width={posterWidth}
              state={held}
              // The (i) is a library affordance and never appears on a search tile.
              onInfo={
                !searching && 'state' in item
                  ? () => setSheet({ kind: 'actions', movie: item })
                  : undefined
              }
              /*
                Same condition as the (i): a library tile, not a search result. `state` is
                passed as a hint so the screen's LOADING frame knows whether to draw the
                "Watching tonight" card — the row it reads is what actually decides.
              */
              onOpen={
                !searching && 'state' in item
                  ? () => router.push(`/watching?id=${item.id}&state=${item.state}`)
                  : undefined
              }
              // The (+) is the reverse: search only, and only for something not already
              // held — a movie the library has shows its state tag instead.
              onAdd={
                searching && !held ? () => setSheet({ kind: 'add', movie: item }) : undefined
              }
              inSearch={searching}
            />
          );
        }}
        ListEmptyComponent={
          <Empty
            loading={movies === null}
            searching={searching}
            busy={busy}
            term={term}
            error={error}
            filter={filter}
            width={posterWidth}
            guest={isGuest}
          />
        }
      />

      {/*
        Absolute rather than a list header, so posters pass under it rather than stopping
        at it — the one thing that makes the grid feel like it owns the whole screen.
      */}
      <BlurView
        intensity={40}
        tint="dark"
        style={[styles.header, { paddingTop: headerTop, paddingHorizontal: page }]}
      >
        {searching ? (
          <View style={[styles.titleRow, desktop && desk.searchRow]}>
            <View style={[styles.field, desktop && desk.field]}>
              <SearchIcon size={17} color="rgba(255,255,255,0.45)" />
              <TextInput
                ref={field}
                value={query}
                onChangeText={setQuery}
                autoFocus
                autoCorrect={false}
                returnKeyType="search"
                placeholder="Search movies"
                placeholderTextColor="rgba(255,255,255,0.35)"
                selectionColor={brand.primary}
                style={styles.input}
              />
              {query.length > 0 ? (
                <Pressable
                  onPress={() => setQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={10}
                >
                  <CloseIcon size={16} color="rgba(255,255,255,0.45)" />
                </Pressable>
              ) : null}
            </View>
            <Pressable
              onPress={closeSearch}
              accessibilityRole="button"
              accessibilityLabel="Cancel search"
              style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            >
              <Text style={styles.cancelLabel}>Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.titleRow}>
            <Text style={[styles.title, desktop && desk.title]}>Library</Text>
            {/*
              No search for a guest. Every result in it leads to "add to your library",
              which the policies refuse them — so offering it would be a screen whose
              every outcome is an error. The empty shelf below does the asking instead.
            */}
            {isGuest ? null : (
              <Pressable
                onPress={() => setSearching(true)}
                accessibilityRole="button"
                accessibilityLabel="Search"
                hitSlop={12}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <SearchIcon size={22} color="#fff" />
              </Pressable>
            )}
          </View>
        )}

        {/*
          Same control in both modes, so the screen has one vocabulary: in the library
          the chips narrow by state, in search they choose what is being searched.
        */}
        <View style={styles.chips}>
          {searching ? (
            <>
              <Chip
                label="All movies"
                active={scope === 'catalog'}
                onPress={() => setScope('catalog')}
              />
              <Chip
                label="Your library"
                active={scope === 'library'}
                onPress={() => setScope('library')}
              />
            </>
          ) : (
            <>
              <Chip label="All" active={filter === 'all'} onPress={() => setFilter('all')} />
              <Chip
                label="Watched"
                active={filter === 'watched'}
                onPress={() => setFilter('watched')}
              />
              <Chip
                label="Pending"
                active={filter === 'pending'}
                onPress={() => setFilter('pending')}
              />
            </>
          )}
        </View>
      </BlurView>

      <Sheet
        sheet={sheet}
        onClose={() => setSheet(null)}
        // Straight into the confirm, in the panel that is already open.
        onAskRemove={() =>
          sheet?.kind === 'actions' && setSheet({ kind: 'remove', movie: sheet.movie })
        }
        onConfirm={() => {
          if (sheet?.kind === 'add') void add(sheet.movie);
          if (sheet?.kind === 'remove') void remove(sheet.movie);
        }}
        onWatched={() => sheet?.kind === 'actions' && void watched(sheet.movie)}
      />

      <Toast toast={toast} bottom={insets.bottom + 96} />
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      aria-selected={active}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
    </Pressable>
  );
}

function Poster({
  movie,
  width,
  state,
  onInfo,
  onAdd,
  onOpen,
  inSearch,
}: {
  movie: LibraryMovie | CatalogMovie;
  width: number;
  state?: LibraryState;
  /** Library tiles only. Never passed while searching. */
  onInfo?: () => void;
  /** Opens the movie. Library tiles only — a search result has no row to open. */
  onOpen?: () => void;
  /** Search tiles only, and only for a movie the library does not already hold. */
  onAdd?: () => void;
  /** Changes what a held movie's tag says, not whether it has one. */
  inSearch?: boolean;
}) {
  /*
   * One slot, one button, and which one it is says where you are: (i) means this is
   * yours and here is what you can do with it; (+) means it is not yours yet. A search
   * result already in the library gets neither — it wears its state tag instead, which
   * answers the only question a plus would have asked.
   */
  const corner = onInfo ?? onAdd;

  return (
    // The (i) is a sibling of the tile rather than a child of it. Nesting one pressable
    // inside another makes a button inside a button, which is invalid on web and gives
    // a screen reader two overlapping targets to announce.
    <View style={{ width }}>
      <Pressable
        /*
          The tile is the way into the movie. It was inert until 2026-09-09, waiting on a
          detail view; `/watching` is that view — it already draws the backdrop, the poster,
          the title and the way out to the service, and it strips itself back to a look-back
          when the movie is watched rather than pending.

          The (i) beside it is untouched and still owns the ACTIONS (mark watched, remove).
          One is "show me this", the other is "do something to it".
        */
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole="button"
        accessibilityLabel={
          state ? `${movie.title}, ${state === 'pending' ? 'pending' : 'watched'}` : movie.title
        }
        style={({ pressed }) => [pressed && styles.pressed]}
      >
        <View style={[styles.poster, { width, height: width * POSTER_RATIO }]}>
          {movie.posterUrl ? (
            <Image
              source={{ uri: movie.posterUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={220}
              accessible={false}
            />
          ) : (
            <View style={styles.noArt}>
              <Text style={styles.noArtTitle} numberOfLines={4}>
                {movie.title}
              </Text>
            </View>
          )}

          {state ? (
            <>
              {/*
                A short foot under the tag, because poster art runs from The Shining's
                black to The Grand Budapest Hotel's near-white and the tag has to hold
                on both. It also gives every poster the same base, settling the grid.
              */}
              <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.85)']}
                style={styles.foot}
                pointerEvents="none"
              />
              {/*
                The tick is shorthand that only works on the shelf, where everything is
                held and the mark just says which kind. Among search results the same
                tick answers a question nobody asked; what a result has to say there is
                that you already have it, and that takes a word. So every held movie in
                search wears a labelled pill, and only the library gets the bare mark.
              */}
              {state === 'pending' ? (
                <View style={styles.pendingTag}>
                  <Text style={styles.pendingLabel}>Pending</Text>
                </View>
              ) : inSearch ? (
                <View style={styles.heldTag}>
                  <Text style={styles.heldLabel}>In library</Text>
                </View>
              ) : (
                <View style={styles.watchedTag}>
                  <TickIcon size={13} color="#fff" />
                </View>
              )}
            </>
          ) : null}

          {/*
            The tag at the foot has a gradient to sit on; the button needs its own,
            because the top-right corner of a poster is as likely to be white sky as it
            is to be dark. Short and weak enough that it reads as the corner catching
            light rather than as a panel laid over the art.
          */}
          {corner ? (
            <LinearGradient
              colors={['rgba(0,0,0,0.5)', 'transparent']}
              style={styles.crown}
              pointerEvents="none"
            />
          ) : null}
        </View>
      </Pressable>

      {corner ? (
        <Pressable
          onPress={corner}
          accessibilityRole="button"
          accessibilityLabel={
            onInfo ? `Actions for ${movie.title}` : `Add ${movie.title} to your library`
          }
          hitSlop={8}
          style={({ pressed }) => [styles.info, pressed && styles.infoPressed]}
        >
          {onInfo ? <InfoIcon size={19} color="#fff" /> : <PlusCircleIcon size={19} color="#fff" />}
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * The spec's "menu of actions" for one movie (Flow 2, step 3).
 *
 * A sheet rather than a popover anchored to the button: the tiles are 117pt wide and
 * three to a row, so an anchored menu would either cover its neighbours or be too narrow
 * to read. The sheet also has room to show which movie is being acted on, which a grid
 * of near-identical posters genuinely needs.
 */
/**
 * One modal for both the menu of actions and the small confirm that guards adding and
 * removing. Deliberately one, not two: a confirm raised from the menu would have meant a
 * modal on top of a modal, which iOS handles badly, and the two would have had to agree
 * on an animation anyway. Swapping the panel's contents costs nothing — it is already
 * open, already the right shape, and it grows or shrinks from the bottom edge.
 */
function Sheet({
  sheet,
  onClose,
  onAskRemove,
  onConfirm,
  onWatched,
}: {
  sheet: SheetState;
  onClose: () => void;
  onAskRemove: () => void;
  onConfirm: () => void;
  onWatched: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const desktop = useDesktop();

  /*
   * Modal's own animationType="slide" travels the whole modal, dimmer included, so the
   * darkened screen slid up as one sheet-shaped block. The two layers want different
   * animations: the backdrop fades on the spot, and only the panel moves.
   *
   * `shown` lags `sheet` by one exit animation, because the parent clears its selection
   * the moment the sheet is dismissed and the panel still has to draw itself on the way
   * out.
   */
  const [shown, setShown] = useState<SheetState>(sheet);
  const open = useSharedValue(0);
  // Any value at least the panel's own height puts it off screen. Replaced with the
  // real one on first layout, after which every open travels exactly its own height.
  const panelHeight = useSharedValue(600);

  useEffect(() => {
    if (sheet) {
      setShown(sheet);
      open.value = reduceMotion
        ? 1
        : withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (reduceMotion) {
      open.value = 0;
      setShown(null);
      return;
    }
    open.value = withTiming(0, { duration: 190, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) runOnJS(setShown)(null);
    });
  }, [sheet, reduceMotion, open]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: open.value }));
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - open.value) * panelHeight.value }],
  }));
  // Desktop is a dialog in the middle of the screen, so it settles in place rather than
  // travelling up from an edge it is not attached to.
  const dialogStyle = useAnimatedStyle(() => ({
    opacity: open.value,
    transform: [{ translateY: (1 - open.value) * 16 }],
  }));

  const movie = shown?.movie ?? null;
  const state = movie && 'state' in movie ? movie.state : null;

  const content =
    shown && movie ? (
      <>
        <View style={styles.sheetHead}>
          <View style={styles.sheetPoster}>
            {movie.posterUrl ? (
              <Image
                source={{ uri: movie.posterUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                accessible={false}
              />
            ) : null}
          </View>
          <View style={styles.sheetTitles}>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {movie.title}
            </Text>
            <Text style={styles.sheetMeta}>
              {[movie.releaseYear, state && (state === 'pending' ? 'Pending' : 'Watched')]
                .filter(Boolean)
                .join('  ·  ')}
            </Text>
          </View>

          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={10}
            style={({ pressed }) => [styles.close, pressed && styles.actionPressed]}
          >
            <CloseIcon size={17} color="#fff" />
          </Pressable>
        </View>

        {shown.kind === 'actions' ? (
          <>
            {/*
              "Find a movie like this one" USED TO SIT HERE, for watched movies only,
              with no onPress. It is gone rather than finished: Flow 2 needs the quiz
              Edge Function to accept a similar-to request, a loading route and a picks
              variant, and none of that is built or specced. A menu item that does
              nothing is worse than an absent one — it is the first thing an App Store
              reviewer taps.

              To bring it back, restore a `state === 'watched'` branch here rendering
              SparkleIcon + the label. `pickSimilar` in `src/quiz/pick.ts` and
              `npm run quiz:similar` are the engine half, and they already work.

              The spec's rule still holds when it returns: the movie-based quiz "runs
              only on movies in watched state, not pending".
            */}
            {state === 'watched' ? null : (
              <Pressable
                onPress={onWatched}
                accessibilityRole="button"
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              >
                <CheckCircleIcon size={24} color="#fff" />
                <Text style={styles.actionLabel}>Mark as watched</Text>
              </Pressable>
            )}

            <Pressable
              onPress={onAskRemove}
              accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            >
              <MinusCircleIcon size={24} color="#fff" />
              {/*
                "Library" throughout, never "watched list" — the spec uses the latter
                for this action but the app only ever shows the user one place, and
                the confirm and the toast both call it the library.
              */}
              <Text style={styles.actionLabel}>Remove from library</Text>
            </Pressable>
          </>
        ) : (
          <>
            {/* The head above names the movie, so the question does not repeat it. */}
            <Text style={styles.prompt}>
              {shown.kind === 'add'
                ? 'Add this to your library?'
                : 'Remove this from your library?'}
            </Text>

            <View style={styles.confirmRow}>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                style={({ pressed }) => [styles.confirmCancel, pressed && styles.actionPressed]}
              >
                <Text style={styles.confirmCancelLabel}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={onConfirm}
                accessibilityRole="button"
                style={({ pressed }) => [styles.confirmGo, pressed && styles.actionPressed]}
              >
                <Text style={styles.confirmGoLabel}>
                  {shown.kind === 'add' ? 'Add' : 'Remove'}
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </>
    ) : null;

  return (
    <Modal
      visible={shown !== null}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>

      {shown && movie ? (
        desktop ? (
          <View style={desk.center} pointerEvents="box-none">
            <Animated.View style={[desk.dialog, dialogStyle]}>{content}</Animated.View>
          </View>
        ) : (
          <Animated.View
            onLayout={(e) => {
              panelHeight.value = e.nativeEvent.layout.height;
            }}
            style={[styles.sheet, { paddingBottom: insets.bottom + 30 }, panelStyle]}
          >
            {content}
          </Animated.View>
        )
      ) : null}
    </Modal>
  );
}

function Empty({
  loading,
  searching,
  busy,
  term,
  error,
  filter,
  width,
  guest,
}: {
  loading: boolean;
  searching: boolean;
  busy: boolean;
  term: string;
  error: string | null;
  filter: Filter;
  width: number;
  guest: boolean;
}) {
  if (loading) {
    return (
      <View style={styles.empty}>
        <ActivityIndicator color="rgba(255,255,255,0.4)" />
      </View>
    );
  }

  if (searching) {
    // Nothing typed yet: the field is focused and the keyboard is up, so a message here
    // would be talking over the thing the user is already doing.
    if (term.length < 2) return null;
    if (busy) {
      return (
        <View style={styles.empty}>
          <ActivityIndicator color="rgba(255,255,255,0.4)" />
        </View>
      );
    }
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyLine}>No movies match “{term}”.</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyLine}>{error}</Text>
      </View>
    );
  }

  if (filter === 'watched') {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyLine}>No watched movies yet.</Text>
      </View>
    );
  }

  if (filter === 'pending') {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyLine}>Nothing pending.</Text>
        <Text style={styles.emptyHint}>Movies you pick for tonight wait here.</Text>
      </View>
    );
  }

  /*
   * Empty posters in the grid's own rhythm, rather than an icon. The shelf shows the
   * shape of what it is waiting for, which is the only thing on this screen that could
   * carry meaning before there is any content on it.
   */
  return (
    // No top padding, unlike the message states: the outlines have to land exactly where
    // the first row of posters would, or they read as a graphic rather than as the shelf.
    <View style={styles.emptyShelf}>
      <View style={styles.ghosts}>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={[styles.ghost, { width, height: width * POSTER_RATIO, opacity: 1 - i * 0.3 }]}
          />
        ))}
      </View>
      {/*
        A guest's shelf is empty for a different reason, so it says a different thing. The
        ghost posters stay: the shape of what is missing is the same either way, and it is
        the only part of this screen that can mean anything before there is content on it.
      */}
      {guest ? (
        <View style={styles.emptyText}>
          <Text style={styles.emptyLine}>Keep what you watch.</Text>
          <Text style={styles.emptyHint}>
            An account remembers the movies you pick, so the app stops suggesting them.
          </Text>
          <GuestCta />
        </View>
      ) : (
        <View style={styles.emptyText}>
          <Text style={styles.emptyLine}>No movies yet.</Text>
          <Text style={styles.emptyHint}>Movies you add or watch show up here.</Text>
        </View>
      )}
    </View>
  );
}

/**
 * The way out of an empty guest shelf.
 *
 * It goes through `beginConversion` like every other route to an account, so the country
 * and services they chose as a guest travel with them — see `lib/guest.tsx`.
 */
function GuestCta() {
  const router = useRouter();
  const pathname = usePathname();
  const { session } = useAuth();

  return (
    <Pressable
      onPress={() => {
        const user = session?.user;
        void (async () => {
          if (user) await beginConversion(user, pathname);
          router.push('/email');
        })();
      }}
      accessibilityRole="button"
      accessibilityLabel="Create account"
      style={({ pressed }) => [styles.guestCta, pressed && styles.pressed]}
    >
      <Text style={styles.guestCtaLabel}>Create account</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ground },
  guestCta: {
    marginTop: 18,
    height: 50,
    paddingHorizontal: 26,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.primary,
  },
  guestCtaLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },

  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: PAGE,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  titleRow: {
    height: TITLE_ROW,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: { color: '#fff', fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  iconButton: { padding: 4 },

  field: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.10)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 8,
  },
  // outlineStyle is web-only; react-native-web forwards it and native ignores it.
  input: { flex: 1, color: '#fff', fontSize: 15, padding: 0, outlineStyle: 'none' } as object,
  cancel: { paddingVertical: 6 },
  cancelLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },

  chips: { flexDirection: 'row', gap: 8, height: CHIP_ROW, alignItems: 'center', marginTop: 8 },
  chip: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  chipLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600' },
  chipLabelActive: { color: '#000' },

  row: { gap: GUTTER, marginBottom: ROW_GAP },
  poster: {
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
  },
  noArt: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 },
  noArtTitle: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },

  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 46 },
  // Netflix's "New Season" banner: a red rectangle in the poster's bottom-left, not a
  // pill. The only saturated thing in the grid, so pending is the one state that pops.
  pendingTag: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 3,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingLabel: { color: brand.onPrimary, fontSize: 10, fontWeight: '700', letterSpacing: 0.1 },
  // The pending tag inverted. Red is a state you still have to resolve; white is a plain
  // fact about what you already own, so it states itself and stops there.
  heldTag: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heldLabel: { color: '#000', fontSize: 10, fontWeight: '700', letterSpacing: 0.1 },
  // Same slot, no word. Most of the shelf is watched, so a label on every poster would
  // be noise; the mark alone is enough once "Pending" is the thing that shouts. It needs
  // no plate of its own — the foot above is already what it is sitting on.
  watchedTag: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    width: 22,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },

  crown: { position: 'absolute', left: 0, right: 0, top: 0, height: 44 },
  info: { position: 'absolute', top: 5, right: 5, padding: 1 },
  infoPressed: { opacity: 0.6 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 16,
    // 20 because the grabber that used to hold the top open is gone; without replacing
    // its spacing the poster sat 8pt under the sheet's own edge.
    paddingTop: 20,
  },
  // No grabber: it advertises a drag-to-dismiss gesture that does not exist, and the X
  // is now the stated way out. Netflix's own sheet has neither.
  sheetHead: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingBottom: 20 },
  sheetPoster: {
    width: 44,
    height: 44 * POSTER_RATIO,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#262626',
  },
  sheetTitles: { flex: 1, gap: 3 },
  sheetTitle: { color: '#fff', fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  sheetMeta: { color: 'rgba(255,255,255,0.5)', fontSize: 13 },
  close: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // No separators either. The icons already give each row a left edge to start from,
  // which is what the rules were doing, and Netflix rules none of its own.
  action: { height: 54, flexDirection: 'row', alignItems: 'center', gap: 16 },
  actionPressed: { opacity: 0.6 },
  actionLabel: { color: '#fff', fontSize: 15.5, fontWeight: '500' },

  prompt: { color: '#fff', fontSize: 15.5, fontWeight: '500', paddingBottom: 18 },
  confirmRow: { flexDirection: 'row', gap: 10 },
  confirmCancel: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },
  // White rather than the brand red: red is the pending tag's job, and borrowing it for
  // a confirm would make two unrelated things share a colour.
  confirmGo: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmGoLabel: { color: '#000', fontSize: 15, fontWeight: '700' },

  empty: { alignItems: 'center', paddingTop: 64, paddingHorizontal: 24 },
  emptyShelf: { alignItems: 'center' },
  emptyText: { alignItems: 'center', paddingHorizontal: 24 },
  ghosts: { flexDirection: 'row', gap: GUTTER, marginBottom: 30 },
  ghost: {
    borderRadius: 6,
    borderWidth: 1,
    // Strong enough that the graduated fade across the three is actually visible; at the
    // hairline value it was there in the styles and invisible on screen.
    borderColor: 'rgba(255,255,255,0.22)',
  },
  emptyLine: { color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  emptyHint: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13.5,
    marginTop: 6,
    textAlign: 'center',
  },

  pressed: { opacity: 0.7 },
});

const DESK_COLS = 6;
const DESK_GUTTER = 18;
const DESK_HEADER_TOP = 28;

const desk = StyleSheet.create({
  row: { gap: DESK_GUTTER, marginBottom: 24 },
  title: { fontSize: 34, letterSpacing: -0.8 },
  // Search sits at the left with Cancel beside it, not stretched across the whole column.
  searchRow: { justifyContent: 'flex-start', gap: 16 },
  // Longhands, not `flex: 0`: the phone style's `flex: 1` leaves a 0% basis on web that
  // `flex: 0` does not clear, and the field collapsed to a sliver under its own Cancel.
  field: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', width: 440 },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialog: {
    width: 440,
    backgroundColor: '#1A1A1A',
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
  },
});
