import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { markWatched } from '@/lib/library';
import { supabase } from '@/lib/supabase';
import { wholeSentences } from '@/lib/text';
import { brand, ground } from '@/theme/colors';
import { CloseIcon } from '@/ui/icons';

/**
 * Flow 5 step 2: the movie you said you were going to watch tonight.
 *
 * The spec names exactly four things — poster, title, a "watched" button, an X — and this
 * has exactly those. It is the one screen in the app with nothing to browse and nothing to
 * decide; the deciding already happened on the picks screen.
 *
 * THE POSTER LIGHTS THE ROOM. Adam's choice, 2026-09-07, from three directions put to him.
 * A second copy of the same poster sits behind the card, scaled past the screen edges and
 * blurred hard, so the movie's own art colours the whole screen — Dune gives sand and blue,
 * Grave of the Fireflies gives dusk red. Every movie makes this screen look different and
 * there is not one hard-coded colour doing it.
 *
 * WHY THIS AND NOT A FULL-BLEED POSTER, which was the other cinematic option: posters are
 * 1.4 and a phone is about 0.46, so filling the screen crops roughly 35% off the sides and
 * cuts through heads and titles on a lot of the catalog. The glow gets the atmosphere of a
 * full-bleed image while the poster stays whole and uncropped, which matters here — this is
 * the screen where you look at the thing you committed to.
 *
 * The blur is expo-image's own `blurRadius`, NOT a BlurView. BlurView needs something behind
 * it to sample and react-native-web's implementations of that family are unreliable — the
 * app already forks ProgressiveBlur for exactly this reason. blurRadius blurs the image
 * itself, so it behaves the same on both platforms.
 *
 * Root level like /quiz and /picks, NOT inside (app), so it covers the tab bar. It also has
 * to sit outside (app) for a second reason: the six-hour confirmation prompt is mounted on
 * the app shell, and being asked "did you watch that?" while standing on the screen that
 * just committed to something would be absurd.
 */

/**
 * Enough of the movie to draw the screen.
 *
 * The service and the runtime are here because of WHEN this screen is read. You have just
 * decided; the next thing you do is open an app and give up two hours. Which app, and how
 * long, are the only two facts that matter in that moment — and the first build of this
 * screen had neither, which is part of why it felt thin.
 */
type Watching = {
  id: string;
  title: string;
  posterUrl: string | null;
  releaseYear: number | null;
  runtime: number | null;
  overview: string | null;
  backdropUrl: string | null;
  /** The AI's reason, captured when they committed. The only thing the APP says here. */
  why: string | null;
  service: Watchable | null;
  /**
   * What decides which of the two screens this is. `pending` is the commitment — the
   * arrival from the picks screen, with the eyebrow, the why line and "Finished it".
   * `watched` is the read-only look back at it, reached from the Library.
   *
   * Deliberately taken from the ROW rather than from a route param: a deep link can lie
   * about where it came from, but it cannot lie about the state in the database.
   */
  state: 'pending' | 'watched';
};

/**
 * Where they can watch it, and the link that gets them there.
 *
 * `link` is an ordinary https URL that the provider registers as a universal/app link, so
 * opening it lands in the native app on that title. `whiteLogoUrl` is the mark drawn for a
 * coloured surface — logo_url is the dark-theme one and Netflix's is red, which would
 * vanish on the brand-red button.
 */
type Watchable = {
  name: string;
  logoUrl: string | null;
  /** imageSet.lightThemeImage — dark glyphs, the one that works on the white button. */
  onLightLogoUrl: string | null;
  link: string | null;
};

/** "2h 35m". Minutes alone under an hour, matching the picks screen. */
function runtimeLabel(minutes: number | null): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

type MovieRow = {
  id: string;
  title: string;
  poster_url: string | null;
  release_year: number | null;
  runtime: number | null;
  overview: string | null;
  /** Wikipedia-derived, only where Movie of the Night's overview said nothing. */
  synopsis: string | null;
  backdrop_url: string | null;
};

/**
 * The first of the user's own services that carries this movie in their country.
 *
 * Deliberately mirrors suggest_candidates' rule — "if a movie qualifies on more than one of
 * the user's services, show first match" — rather than inventing a second answer, because
 * the picks screen has already told them Netflix and this screen must not say Prime.
 */
async function resolveService(userId: string, movieId: string): Promise<Watchable | null> {
  const { data: profile } = await supabase
    .from('profile').select('country_code').eq('id', userId).maybeSingle();
  const { data: mine } = await supabase
    .from('user_service').select('service_id').eq('user_id', userId);
  const ids = (mine ?? []).map((r) => r.service_id as string);
  if (!profile || ids.length === 0) return null;

  const { data } = await supabase
    .from('availability')
    .select('service_id, link, service:service_id(name, logo_url, logo_on_light_url)')
    .eq('movie_id', movieId)
    .eq('country_code', profile.country_code)
    .in('service_id', ids)
    .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString())
    .limit(1)
    .maybeSingle();

  const row = data as unknown as {
    link: string | null;
    service: { name: string; logo_url: string | null; logo_on_light_url: string | null };
  } | null;
  if (!row) return null;
  return {
    name: row.service.name,
    logoUrl: row.service.logo_url,
    onLightLogoUrl: row.service.logo_on_light_url,
    link: row.link,
  };
}

export default function WatchingTonight() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { session } = useAuth();
  const reduceMotion = useReducedMotion();
  /**
   * `state` is a HINT and nothing more. The row read below is the authority for every
   * decision on this screen; this exists only so the LOADING frame knows whether to draw
   * the "Watching tonight" title card. Without it, opening a movie you watched weeks ago
   * flashes that claim for the length of one database read before correcting itself.
   *
   * Absent, wrong or malicious, the worst it can do is show or omit an eyebrow for ~300ms.
   */
  const { id, state: hinted } = useLocalSearchParams<{ id?: string; state?: string }>();

  const userId = session?.user.id ?? null;

  const [movie, setMovie] = useState<Watching | null>(null);
  /**
   * The provider wordmark's own width-to-height ratio, learned when it loads.
   *
   * A FIXED width cannot work here. The marks run from about 1.2:1 to 3.7:1, so one box
   * fits none of them: contentFit="contain" then centres the artwork inside whatever is
   * left, and on a nearly-square mark like HBO Max's that is ~19pt of dead space on each
   * side — the button reads as "Open in" and then, after a gap, a logo.
   *
   * Sizing the box to the artwork makes the pair sit as one phrase whatever the service.
   */
  const [logoAspect, setLogoAspect] = useState<number | null>(null);
  /**
   * The height of the title-and-meta block, measured rather than assumed.
   *
   * Adam wants the Open button's centre line exactly midway between the bottom of the meta
   * line and the bottom of the poster. That distance depends on how many lines the title
   * wraps to — one for Dune, two for A Beautiful Mind, three for a long one — so it cannot
   * be a constant. Measured on layout and the gap solved from it.
   */
  const [headBlock, setHeadBlock] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'gone'>('loading');
  const [saving, setSaving] = useState(false);

  /**
   * Reads the movie through the PENDING ROW rather than straight from the catalog, which
   * makes one query do two jobs: it fetches the poster and title, and it proves this user
   * actually has this movie pending.
   *
   * That matters because the screen is reachable by URL. Landing here on a movie you never
   * committed to would show a commitment that does not exist, and the X would then return
   * you to a carousel that is not there either.
   */
  useEffect(() => {
    let live = true;
    (async () => {
      if (!userId || !id) {
        if (live) setStatus('gone');
        return;
      }

      const { data, error } = await supabase
        .from('user_movie')
        .select('state, why, movie:movie_id(id, title, poster_url, release_year, runtime, overview, synopsis, backdrop_url)')
        .eq('user_id', userId)
        .eq('movie_id', id)
        // Both states this screen serves. `not_watched` is deliberately excluded: it is
        // not on the shelf and there is nothing here to say about it.
        .in('state', ['pending', 'watched'])
        .maybeSingle();
      if (!live) return;

      const row = data as unknown as
        | { state: 'pending' | 'watched'; why: string | null; movie: MovieRow }
        | null;
      const m = row?.movie;
      if (error || !m) {
        setStatus('gone');
        return;
      }

      // Where they can actually watch it, resolved the same way the picks screen does:
      // the user's country, their services, first match wins. A second read rather than a
      // join because availability and what a service is CALLED are separate concerns —
      // the same split serviceCounts() and the picks screen already use.
      const service = await resolveService(userId, m.id);
      if (!live) return;

      setMovie({
        id: m.id,
        title: m.title,
        posterUrl: m.poster_url,
        releaseYear: m.release_year,
        runtime: m.runtime,
        /*
         * The Wikipedia-derived synopsis when there is one, otherwise Movie of the Night's
         * overview. This screen reads the `movie` row directly, so it does NOT get the
         * coalesce that `suggest_candidates` applies for the picks screen — it has to do
         * it here or it would show the thin line the whole exercise replaced.
         */
        overview: m.synopsis ?? m.overview,
        backdropUrl: m.backdrop_url,
        why: row?.why ?? null,
        service,
        state: row!.state,
      });
      setStatus('ready');
    })();

    return () => {
      live = false;
    };
  }, [userId, id]);

  /**
   * Home, clearing the whole stack behind it.
   *
   * dismissAll rather than replace, and the difference matters: replace swaps only THIS
   * screen, leaving the spent picks set sitting underneath, so a back swipe would return
   * the user to a carousel whose chosen card they have just finished watching. Reached by
   * URL there is no stack to dismiss, which is what the guard is for.
   */
  function goHome() {
    if (router.canGoBack()) router.dismissAll();
    else router.replace('/');
  }

  /**
   * Nothing to come back to once it is watched: the picks set underneath is spent, and one
   * of its three cards is now a movie they have just told us they finished.
   */
  async function watched() {
    if (!userId || !movie || saving) return;
    setSaving(true);
    try {
      await markWatched(userId, movie.id);
      goHome();
    } catch {
      setSaving(false);
    }
  }

  /**
   * The spec: "returns to quiz screen. Movie stays pending." In this app that is the picks
   * screen, which is still mounted underneath because picks pushed rather than replaced —
   * so back lands on the same carousel, on the same card.
   *
   * Reached by URL there is nothing behind it, and home is the honest fallback.
   */
  function close() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  const meta = [movie?.releaseYear, runtimeLabel(movie?.runtime ?? null)].filter(Boolean).join('   ');

  /**
   * The arrival. Two beats, not one: the poster resolves first, then the block underneath
   * rises into place behind it.
   *
   * This is the difference between a screen and a moment, and it is why the first build of
   * this screen fell flat even once the layout was right — it simply appeared. Adam:
   * *"This is the climax of the app."* A climax needs to land, not cut.
   */
  const enter = useSharedValue(0);
  useEffect(() => {
    if (status !== 'ready') return;
    enter.value = reduceMotion
      ? 1
      : withTiming(1, { duration: 760, easing: Easing.bezier(0.22, 0.8, 0.24, 1) });
  }, [status, enter, reduceMotion]);

  // Settles out of a slight over-scale, so it reads as coming to rest rather than fading up.
  const artStyle = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0, 0.5], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(enter.value, [0, 1], [1.07, 1], Extrapolation.CLAMP) }],
  }));

  // Behind the poster on purpose: the movie arrives, then the facts about it do.
  const footStyle = useAnimatedStyle(() => ({
    opacity: interpolate(enter.value, [0.28, 0.85], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(enter.value, [0.28, 1], [26, 0], Extrapolation.CLAMP) },
    ],
  }));

  /**
   * Not a header — a title card.
   *
   * It began as a plain 17pt header title, the same one every other screen uses, and Adam's
   * note was that it needed to be *"a bit more grand"*. He is right: this is the one screen
   * that announces something rather than labelling itself, and 17pt regular chrome
   * announces nothing.
   *
   * The grandeur has to come from scale, spacing and colour, because there is no display
   * face in this app — it is the system font everywhere. So: bigger, tracked open, centred,
   * over the short red brand rule that PosterFallback already uses to mark a title card.
   * Reusing that rule rather than inventing a flourish keeps it in the app's own vocabulary.
   *
   * The X floats free of it at the top right rather than sharing a row, so the announcement
   * sits on the screen's true centre line and is not balanced against a control.
   */
  const chrome = (
    <>
      {/* The WHOLE card goes, not just its words: the brand rule under an absent eyebrow
          is a red dash floating in the dark, which reads as a rendering fault. */}
      {hinted === 'watched' ? null : (
        <View style={styles.titleCard} pointerEvents="none">
          <View style={styles.rule} />
          <Text style={styles.eyebrow}>Watching tonight</Text>
        </View>
      )}
      <Pressable
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <CloseIcon size={27} color="#fff" />
      </Pressable>
    </>
  );

  if (status !== 'ready' || !movie) {
    return (
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 22) + 14 }]}>
        <StatusBar style="light" />
        {chrome}
        <View style={styles.state}>
          {status === 'loading' ? (
            <ActivityIndicator color="rgba(255,255,255,0.4)" />
          ) : (
            <>
              <Text style={styles.stateText}>This is not waiting to be watched any more.</Text>
              <Pressable
                onPress={goHome}
                accessibilityRole="button"
                style={({ pressed }) => [styles.stateBtn, pressed && styles.pressed]}
              >
                <Text style={styles.stateBtnLabel}>Go to Tonight</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    );
  }

  /**
   * The real horizontal backdrop, at its own size.
   *
   * 0.34 of the screen holds both shapes the API serves — measured 2026-08-31 as either
   * 1080x607 (16:9) or 1080x810 (4:3) — without either being badly cropped. Dune's came back
   * at 1440 wide, which across a 402pt band is no upscale at all on a 3x display. THIS is
   * what the top of this screen was always supposed to be; the blurred poster it replaced
   * was a 3x upscale wearing a blur to hide it.
   */
  /**
   * The whole difference between the two screens, in one line.
   *
   * A watched movie is a LOOK BACK: the eyebrow would be a false claim, "Finished it" would
   * offer to do something already done, and the why line was written for a night that has
   * passed. Everything else — the backdrop, the poster, the title, the plot, and the way
   * out to the service — is just as useful afterwards as before.
   */
  const readOnly = movie.state === 'watched';

  const BAND = height * 0.34;
  /** The top-inset floor this app uses everywhere; see "The top-inset trap". */
  const topPad = Math.max(insets.top, 22) + 14;
  // 137pt on a 402pt screen. The stored poster is 480px, so on a 3x display it is only
  // crisp up to 480/3 = 160pt. At this size it is genuinely sharp.
  const posterW = Math.min(width * 0.34, 150);
  const posterH = posterW * POSTER_RATIO;

  /**
   * The gap between the meta line and the Open button, solved so the button's CENTRE sits
   * exactly halfway between the meta's bottom edge and the poster's bottom edge.
   *
   *   buttonTop    = headBlock + offset
   *   buttonCentre = buttonTop + OPEN_HEIGHT / 2  ==  (headBlock + posterH) / 2
   *   => offset    = (posterH - headBlock) / 2 - OPEN_HEIGHT / 2
   *
   * Floored, because a three-line title can make the block taller than the poster and a
   * negative margin would pull the button up over the text.
   */
  const openOffset = Math.max(14, (posterH - headBlock) / 2 - OPEN_HEIGHT / 2);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/*
        ⚠ THE BACKDROP SCROLLS WITH THE PAGE, and it did not used to.

        It was an absolutely-positioned band pinned at the top, with the ScrollView starting
        below it on a negative `marginTop` so the poster could overlap. That looked right at
        rest and was wrong the moment anyone scrolled: a ScrollView clips to its FRAME, and
        that frame began part-way down the screen, so the title and poster were cut off at
        an invisible line that happened to sit under the artwork. It read as the content
        sliding underneath the backdrop. Adam hit it on the device, 2026-09-08.

        Making the band the first thing INSIDE the scroller fixes it at the cause: there is
        no mid-screen frame edge left to clip against, and the whole page now moves as one
        the way the Letterboxd reference does. The poster's overlap is preserved by the
        negative margin on the block below rather than by offsetting the scroller itself.

        Only the close X stays pinned — it is the way off this screen and must not scroll
        away.
      */}
      {/* With no button below it the scroller runs to the screen's edge, so in read-only
          mode it carries the bottom inset that the foot was providing. */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, readOnly && { paddingBottom: insets.bottom + 28 }]}
      >
        <View style={{ height: BAND }}>
          <Animated.View style={[StyleSheet.absoluteFill, artStyle]} pointerEvents="none">
            {movie.backdropUrl ? (
          <Image
            source={{ uri: movie.backdropUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={320}
            accessible={false}
          />
        ) : movie.posterUrl ? (
          // No backdrop stored for this movie yet. The poster, blurred hard, is a colour
          // field rather than a picture — not as good, but better than a hole.
          <Image
            source={{ uri: movie.posterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition="center"
            blurRadius={45}
            accessible={false}
          />
        ) : null}
            <LinearGradient
              colors={['rgba(18,18,18,0.62)', 'rgba(18,18,18,0.05)', 'rgba(18,18,18,0.7)', ground]}
              locations={[0, 0.32, 0.82, 1]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>

          {/* On the band and travelling with it, so the announcement stays with the art.
              Gone entirely on a look back — the band's own height is fixed, so nothing
              below it moves. */}
          {readOnly ? null : (
            <View style={[styles.titleCard, { marginTop: topPad }]} pointerEvents="none">
              <View style={styles.rule} />
              <Text style={styles.eyebrow}>Watching tonight</Text>
            </View>
          )}
        </View>

        {/*
          0.3 rather than 0.62: only a third of the poster sits inside the backdrop, which
          drops the whole block and closes the gap that was pooling above the button.

          This is a negative margin on the CONTENT now, not an offset on the scroller —
          identical geometry at rest, but with no frame edge part-way down the screen for
          the content to be cut against once it moves.
        */}
        <Animated.View style={[footStyle, { marginTop: -(posterH * 0.3) }]}>
          {/*
            The reference's shape: type on the left, poster raised on the right so it
            overlaps the backdrop's lower edge. The poster is the object in front; the
            backdrop is the room behind it.
          */}
          <View style={styles.identity}>
            <View style={styles.column}>
              <View onLayout={(e) => setHeadBlock(e.nativeEvent.layout.height)}>
                <Text style={styles.title} numberOfLines={3}>
                  {movie.title}
                </Text>
                {meta ? <Text style={styles.meta}>{meta}</Text> : null}
              </View>

              {/*
                THE RATING IS DELIBERATELY NOT HERE. The API returns one averaged 0-100
                figure and no breakdown — no IMDb, no Rotten Tomatoes, nothing to attribute
                it to — so every label for it was either vague or a claim we cannot support.
                Adam's call: by the time someone reaches this screen they have already
                chosen, and a score they cannot source is the least useful thing on it.
              */}

              {/*
                THE PRIMARY ACTION, and it sits IN the column beside the poster rather than
                full width beneath it. Full width left a dead band the height of the poster
                to its left, which was the largest empty area on the screen.

                It belongs to the moment of arrival: committing to a movie ends with opening
                the app that plays it. "Finished it" stays quiet at the bottom for two hours
                later.

                `link` is an ordinary https URL. HBO Max, Prime Video and Apple TV all
                register their hosts as iOS Universal Links and Android App Links, so openURL
                lands in the installed app on this exact title and falls back to the browser
                when it is not. No SDKs, no custom schemes, nothing per-provider to maintain.
              */}
              {movie.service?.link ? (
                <Pressable
                  onPress={() => Linking.openURL(movie.service!.link!).catch(() => {})}
                  accessibilityRole="button"
                  accessibilityLabel={`Open in ${movie.service.name}`}
                  style={({ pressed }) => [
                    styles.open,
                    { marginTop: openOffset },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.openLabel}>Open in</Text>
                  {/* The mark drawn for a LIGHT surface — dark glyphs. The dark-theme mark
                      is light-coloured and the white one is white; both vanish here. */}
                  {movie.service.onLightLogoUrl ? (
                    <Image
                      source={{ uri: movie.service.onLightLogoUrl }}
                      style={[
                        styles.openLogo,
                        // Capped, so a very wide mark cannot push the label out of a button
                        // that has the poster beside it.
                        // 112 is the ceiling the column allows: "Open in" is ~58pt and the
                        // button has 12pt of padding a side, so a wider mark would push the
                        // label out of a button that already has the poster beside it.
                        logoAspect ? { width: Math.min(LOGO_HEIGHT * logoAspect, 112) } : null,
                      ]}
                      contentFit="contain"
                      onLoad={(e) => {
                        const { width: w, height: h } = e.source;
                        if (w && h) setLogoAspect(w / h);
                      }}
                      accessible={false}
                    />
                  ) : (
                    <Text style={styles.openLabel}>{movie.service.name}</Text>
                  )}
                </Pressable>
              ) : readOnly ? (
                /*
                  Nothing to open: `resolveService` found no row for this movie on the
                  user's services in their country, so either it has left the catalog or
                  they no longer pay for what carried it.

                  It keeps the button's 50pt slot so the geometry above — which centres this
                  block between the meta line and the poster's foot — is unchanged, but it
                  is deliberately NOT a pill. A white box here would read as a control that
                  does nothing, which is the failure this app keeps having to design out.
                  A plain muted word, aligned with the title, reads as a statement.
                */
                <View style={[styles.unavailable, { marginTop: openOffset }]}>
                  <Text style={styles.unavailableLabel}>Unavailable</Text>
                </View>
              ) : null}
            </View>

            <View style={[styles.poster, { width: posterW, height: posterH }]}>
              {movie.posterUrl ? (
                <Image
                  source={{ uri: movie.posterUrl }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={280}
                  accessible={false}
                />
              ) : null}
            </View>
          </View>

          {/*
            The app's own voice, and the reason this screen is not just a detail page. It
            takes the raised panel the picks screen already gives it — same surface, same
            heading — because it is the same thing said in the same voice, and the user has
            just read it one screen ago.
          */}
          {/*
            ⚠ `readOnly` is doing real work here — do not simplify this to `movie.why`.
            `why` lives on the user_movie row, so a movie that was pending KEEPS the line it
            was given when it becomes watched. Without this test the look-back screen would
            still be explaining why it was picked for a night that is over.
          */}
          {movie.why && !readOnly ? (
            <View style={styles.why}>
              <Text style={styles.whyHeading}>Why this one</Text>
              <Text style={styles.whyBody}>{movie.why}</Text>
            </View>
          ) : null}

          {movie.overview ? (
            <Text style={styles.plot}>{wholeSentences(movie.overview)}</Text>
          ) : null}
        </Animated.View>
      </ScrollView>

      {/*
        Outside the scroller, so it stays put while the page moves under it. The title card
        travels with the artwork; this does not, because it is the only way off the screen.
      */}
      <Pressable
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={({ pressed }) => [styles.close, { top: topPad }, pressed && styles.pressed]}
      >
        <CloseIcon size={27} color="#fff" />
      </Pressable>

      {/*
        The scroll area ends flush against the button, and a long synopsis was being cut
        mid-line there — which reads as a rendering bug rather than as "there is more".
        A short fade to the ground says scrollable without adding a scrollbar to a screen
        that has no other chrome.
      */}
      <LinearGradient
        colors={['rgba(18,18,18,0)', ground]}
        // Sits on top of whatever ends the screen: the button when there is one, the
        // bottom of the page when there is not.
        style={[styles.fade, { bottom: readOnly ? insets.bottom : insets.bottom + 20 + 54 }]}
        pointerEvents="none"
      />

      {/* The commitment's own control. A movie already watched has nothing to finish. */}
      {readOnly ? null : (
        <Animated.View
          style={[styles.foot, { paddingBottom: insets.bottom + 20 }, footStyle]}
        >
          <Pressable
            onPress={watched}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Finished it"
            style={({ pressed }) => [styles.watched, pressed && styles.pressed]}
          >
            {/* "I've watched it" was accurate and clumsy. This finishes the sentence the
                screen opens with — the header says Watching tonight, this says it is done.
                Adam's copy to settle; alternatives that also work: "All done", "Watched it". */}
            <Text style={styles.watchedLabel}>Finished it</Text>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

/** The Library tile's ratio, and the picks card's. Same art, same shape, every screen. */
const POSTER_RATIO = 1.4;

/**
 * 30, NOT the label's 19pt cap height — and the difference is padding, not taste.
 *
 * These are not bare wordmarks. Netflix's asset is 309x160, a 1.93:1 box around a wordmark
 * that is really about 3.7:1, so roughly half of its height is transparent margin. Matching
 * the BOX to the type leaves the glyphs at half the size of the words beside them, which is
 * exactly what made "NETFLIX" unreadable at 19. The picks screen learned the same thing and
 * went from 15 to 30 for it.
 */
const LOGO_HEIGHT = 30;

/** Tall enough to hold a 30pt wordmark with air around it. */
const OPEN_HEIGHT = 50;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ground, overflow: 'hidden' },

  band: { position: 'absolute', top: 0, left: 0, right: 0 },

  titleCard: { alignItems: 'center', gap: 12 },
  // PosterFallback's rule, same 34x3: the app's existing mark for "this is a title card".
  rule: { width: 34, height: 3, borderRadius: 2, backgroundColor: brand.primary },
  eyebrow: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
    // Tracked open. Without a display face this is most of what separates an announcement
    // from a label.
    letterSpacing: 0.9,
  },
  close: {
    position: 'absolute',
    right: 15,
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  pressed: { opacity: 0.6 },

  state: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, gap: 20 },
  stateText: { color: '#9A9AA5', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  stateBtn: {
    height: 52,
    paddingHorizontal: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.primary,
  },
  stateBtnLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '600' },

  // The reference's shape: type on the left, poster raised on the right, both hanging off
  // the same 20pt gutter the rest of the app uses.
  identity: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 18,
    paddingHorizontal: 20,
  },
  column: { flex: 1, paddingTop: 2 },

  poster: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },

  title: {
    color: '#fff',
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  meta: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '500', marginTop: 10 },
  // Fixed height, free width: the wordmarks run from roughly 1.2:1 to 3.7:1, so matching
  // their heights is the only thing that makes them look like one size.
  // 34, not 24. The catalog's marks are not bare wordmarks — Netflix's is a 309x160 asset
  // at 1.93:1 against a true wordmark's 3.7:1 — so roughly half of one is padding, and a
  // height tuned to the box leaves the glyphs looking half the size they should be.

  scroll: { paddingBottom: 24 },

  // In the column, so it uses the band beside the poster instead of leaving it empty.
  // Shorter and tighter than a full-width button because it has less room to work in.
  open: {
    height: OPEN_HEIGHT,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  openLabel: { color: '#000', fontSize: 15, fontWeight: '700' },

  /* Holds the Open button's slot exactly, so the block's measured centring is unchanged,
     but draws no box — a statement, not a control that refuses to work. Left-aligned to
     the title above it rather than centred in a pill that is not there. */
  unavailable: { height: OPEN_HEIGHT, justifyContent: 'center' },
  unavailableLabel: { color: 'rgba(255,255,255,0.4)', fontSize: 15, fontWeight: '600' },
  // Width is a placeholder until onLoad reports the artwork's real ratio — see logoAspect.
  openLogo: { height: LOGO_HEIGHT, width: 56 },

  // The picks screen's own panel, to the point: same #1A1A1A surface, same heading, same
  // type. It is the only thing on either screen that the APP says rather than the catalog,
  // and it should not change voice between them.
  why: { backgroundColor: '#1A1A1A', borderRadius: 14, padding: 16, marginTop: 26, marginHorizontal: 20 },
  whyHeading: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.2 },
  whyBody: { color: '#C8C8C8', fontSize: 14.5, lineHeight: 21, marginTop: 8 },

  plot: { color: 'rgba(255,255,255,0.5)', fontSize: 14.5, lineHeight: 21, marginTop: 22, paddingHorizontal: 20 },
  // Short, and sitting directly on the button's top edge. At 44 starting higher up it
  // greyed out two perfectly readable lines and looked like a rendering fault.
  fade: { position: 'absolute', left: 0, right: 0, height: 22 },
  foot: { paddingHorizontal: 20, paddingTop: 10 },

  watched: {
    height: 54,
    borderRadius: 27,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  watchedLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
