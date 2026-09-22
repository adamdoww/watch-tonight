import Constants from 'expo-constants';
import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { changeCountry, deleteAccount } from '@/lib/account';
import { adPrivacyOptionsRequired, showAdPrivacyOptions } from '@/lib/ads';
import { useAuth } from '@/lib/auth';
import { countryName } from '@/lib/countries';
import { desktopGutter, useDesktop } from '@/lib/desktop';
import { humanError } from '@/lib/errors';
import { beginConversion } from '@/lib/guest';
import {
  addService,
  currentServices,
  lookupAuthMethod,
  removeService,
  servicesFor,
  supportedCountries,
  type Service,
} from '@/lib/onboarding';
import { brand, ground } from '@/theme/colors';
import { CountryPicker } from '@/ui/CountryPicker';
import { CouchMark } from '@/ui/CouchMark';
import { ServiceGrid } from '@/ui/ServiceGrid';
import { TextField } from '@/ui/TextField';
import { Toast, useToast } from '@/ui/Toast';
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  GlobeIcon,
  LifebuoyIcon,
  LockIcon,
  ScreenIcon,
  ShieldCheckIcon,
  SignOutIcon,
  TrashIcon,
} from '@/ui/icons';

/**
 * Built to Adam's reference: Luma's Settings screen, inverted onto this app's ground.
 *
 * WHAT THE REFERENCE ACTUALLY IS, and what was kept. Not an iOS Settings list — there are
 * no grouped cards, no inset panels and no dividers anywhere. Rows float directly on the
 * ground and are separated by space alone, the labels are far larger than a system list
 * (19 here against iOS's 17), and the icons are outlined rather than filled. Quiet
 * sentence-case section headers group them, and the way out sits apart at the bottom under
 * no header at all, because signing out is not one of the things you came here to change.
 *
 * WHAT COULD NOT BE KEPT. The reference is a modal sheet, so it has a grab handle and a
 * close X. This is a TAB — one of the three in the floating pill — so there is nothing to
 * close and no sheet to drag. Adding an X would be a button that either does nothing or
 * throws the user onto a tab they did not ask for.
 *
 * THE ONE ADDITION. The reference shows no values on its rows, only chevrons. Country and
 * Streaming services show theirs, because they are the two settings that decide which
 * movies this app is allowed to offer — and "Country ›" with nothing beside it means
 * tapping to find out what it is currently set to.
 */

/**
 * The public pages, live at watchtonightapp.com since 2026-09-09.
 *
 * Apple wants the privacy URL in App Store Connect and that is what actually clears the
 * rejection; linking them from in here is ordinary practice rather than a requirement, and
 * it costs nothing now that the URLs are real. Trailing slashes included — the site is
 * Cloudflare Pages serving directories, so the un-slashed form takes a redirect.
 */
const PRIVACY_URL = 'https://watchtonightapp.com/privacy/';
const SUPPORT_URL = 'https://watchtonightapp.com/support/';

/**
 * ⚠ THE ATTRIBUTION BELOW IS A LICENCE CONDITION, NOT A COURTESY. Do not remove it.
 *
 * Movie of the Night's terms require attribution wherever their data is displayed, which
 * is every screen in this app.
 *
 * Wikipedia is CC BY-SA, and that is the whole reason it could be used at all: the two
 * alternatives were TMDB at $149/mo and OMDb, whose own site states its content is
 * CC BY-NC — non-commercial, which this app is not. BY-SA permits commercial use ON
 * CONDITION of attribution. Removing this line removes the right to ship the text.
 */
const MOTN_URL = 'https://www.movieofthenight.com/';
const WIKIPEDIA_URL = 'https://en.wikipedia.org/';
const CC_BY_SA_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

/** Clearance for the floating tab bar, the same figure Tonight and Library use. */
const TAB_CLEARANCE = 120;

const PAGE = 20;

/**
 * How far the first thing on a screen sits from the top.
 *
 * THE FLOOR IS THE WHOLE POINT. `useSafeAreaInsets()` reports top = 0 on web, and inside a
 * native Modal it can report 0 as well, because the modal is its own window and never sees
 * the provider's measurements. So `insets.top + n` silently collapses to `n` in both places
 * and the title ends up jammed against the edge — which looks fine on a notched phone in
 * development and wrong everywhere else.
 *
 * Below a notch this returns the floor; on a device it adds a normal nav-bar gap under the
 * status bar rather than stacking a second one.
 */
const topPad = (top: number) => Math.max(top + 16, 40);

/**
 * Desktop: a settings column held to a readable width and centred on the page, rather than
 * stretching a row label and its value 1,100px apart. Adam's call over an earlier version
 * that aligned it to the left content edge: information should not sit off to one side.
 */
const DESK_COLUMN = 720;
const DESK_TOP = 28;

export default function Profile() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const { width } = useWindowDimensions();
  const gutter = desktopGutter(width);
  const { profile, session, setupComplete, refresh, signOut, isGuest } = useAuth();
  const { toast, announce } = useToast();

  const userId = session?.user.id ?? null;
  const email = session?.user.email ?? '';
  const meta = session?.user.user_metadata as { name?: string; full_name?: string } | undefined;
  const name = isGuest ? 'Guest' : profile?.name ?? meta?.name ?? meta?.full_name ?? '';

  const pathname = usePathname();

  /**
   * ⚠ DEVELOPMENT ONLY, AND THE GUARD IS WHAT MAKES IT SAFE TO EXIST.
   *
   * A guest has no way out of being one, deliberately: signing out would abandon the
   * anonymous session holding their country, services and history with no credentials
   * anywhere that could get it back. That is right for a real user and useless for testing
   * — there is no way back to the welcome screen without clearing site data, and on a
   * device there is no way at all short of deleting the app.
   *
   * So the row exists only under `__DEV__`, which is FALSE in a Release build. It is
   * additionally gated on being a guest, so it can never be the button that deletes Adam's
   * own account by a mis-tap.
   *
   * It reuses `deleteAccount()` rather than adding a second way to destroy a user: that
   * function takes the id from the verified token, clears every cascade, and ends with a
   * local signOut — which is required, not tidiness, because a token for a deleted user
   * still looks valid to the client and every call would 401 behind a screen that believes
   * it is signed in.
   */
  async function resetGuest() {
    try {
      await deleteAccount();
    } catch (e) {
      announce(humanError(e, 'Could not reset. Check your connection.'));
    }
  }

  /**
   * A guest setting off to make an account, or to sign into one they already have.
   *
   * Both go through `beginConversion` so the country and services they chose as a guest
   * travel with them — and so the anonymous account they leave behind is retired rather
   * than left for the nightly sweep.
   */
  async function toAccount(mode?: 'login') {
    const user = session?.user;
    if (user) await beginConversion(user, pathname);
    router.push(mode === 'login' ? { pathname: '/email', params: { mode } } : '/email');
  }

  const [countryCodes, setCountryCodes] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [editingServices, setEditingServices] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /**
   * Whether this account signs in with a password at all. A Google account has none, and
   * offering to change one would open a screen that cannot do anything.
   */
  const [hasPassword, setHasPassword] = useState(false);
  const [serviceCount, setServiceCount] = useState<number | null>(null);
  /**
   * Whether Google requires a consent-withdrawal entry point for this user. False outside
   * the EEA/UK, and false on web, so the row is absent rather than inert.
   */
  const [adPrivacy, setAdPrivacy] = useState(false);

  /**
   * On FOCUS, not on mount. Consent status is populated by `primeAds()` from the app shell,
   * which is still in flight while the tabs are mounting — so a mount-only read on a first
   * launch can answer before Google has decided, and this tab then stays mounted showing
   * that answer until the app is restarted. That is the stale-tab trap this project has
   * already paid for twice; see CLAUDE.md.
   */
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void adPrivacyOptionsRequired().then((req) => {
        if (live) setAdPrivacy(req);
      });
      return () => {
        live = false;
      };
    }, []),
  );

  useEffect(() => {
    supportedCountries()
      .then(setCountryCodes)
      .catch(() => setCountryCodes([]));
  }, []);

  useEffect(() => {
    if (!email) return;
    lookupAuthMethod(email)
      .then((m) => setHasPassword(m === 'password'))
      // A failed lookup hides the row rather than showing one that might not work.
      .catch(() => setHasPassword(false));
  }, [email]);

  // Re-read on every return to the screen, so the count is right after the sheet closes
  // and after a country change has pruned it.
  useEffect(() => {
    if (!userId) return;
    currentServices(userId)
      .then((ids) => setServiceCount(ids.length))
      .catch(() => setServiceCount(null));
  }, [userId, editingServices, profile?.country_code]);

  async function onCountry(code: string) {
    if (!userId || code === profile?.country_code) return;
    try {
      const dropped = await changeCountry(userId, code);
      await refresh();
      announce(
        dropped.length === 0
          ? `Now watching in ${countryName(code)}.`
          : `Now watching in ${countryName(code)}. ${dropped.join(' and ')} ${
              dropped.length === 1 ? 'is' : 'are'
            } not available there, so ${dropped.length === 1 ? 'it has' : 'they have'} been removed.`,
      );
    } catch (e) {
      announce(humanError(e, 'Could not change your country. Try again.'));
    }
  }

  /**
   * Out to the browser.
   *
   * `Linking.openURL` opens the system browser on a device, and on web react-native-web
   * defaults the target to `_blank` — so neither platform drops the app to show the page.
   *
   * The failure is announced rather than swallowed. This screen already paid for that
   * lesson once: on a row that promises to lead somewhere, a silent catch is indistinct
   * from a dead button. The toast names where the page lives, so it stays useful to
   * someone whose browser will not open.
   */
  function openPage(url: string, what: string) {
    Linking.openURL(url).catch(() =>
      announce(`Could not open the ${what}. It is at ${url.replace('https://', '')}`),
    );
  }

  const services =
    serviceCount === null ? '' : serviceCount === 0 ? 'None chosen' : `${serviceCount} chosen`;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <ScrollView
        contentContainerStyle={[
          styles.body,
          desktop
            ? {
                paddingTop: DESK_TOP,
                paddingBottom: 64,
                paddingHorizontal: Math.max(gutter, (width - DESK_COLUMN) / 2),
              }
            : { paddingTop: topPad(insets.top), paddingBottom: insets.bottom + TAB_CLEARANCE },
        ]}
      >
        <Text accessibilityRole="header" style={[styles.screenTitle, desktop && desk.screenTitle]}>
          Profile
        </Text>

        {/*
          The reference's identity block, with a monogram where it has a photograph. There
          are no avatars anywhere in this app — no upload, no storage bucket — so the
          alternative was to drop the circle entirely, which collapses the block into two
          lines of text and loses the shape the rest of the screen hangs off.
        */}
        <View style={styles.identity}>
          <View style={styles.monogram}>
            <Text style={styles.monogramLetter}>
              {(name || email || '?').trim().charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={styles.identityText}>
            {name ? (
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
            ) : null}
            {/* A guest has no email. Saying what they are instead keeps the block from
                collapsing to a single word with an empty line under it. */}
            <Text style={styles.email} numberOfLines={1}>
              {isGuest ? 'No account yet' : email}
            </Text>
          </View>
        </View>

        {profile ? (
          <>
            <SectionHeader>Your setup</SectionHeader>
            <Row
              icon={<GlobeIcon size={25} color={ICON} />}
              label="Country"
              value={countryName(profile.country_code)}
              onPress={() => setPicking(true)}
            />
            <Row
              icon={<ScreenIcon size={25} color={ICON} />}
              label="Streaming services"
              value={services}
              /* The only value on the screen that is ever red: it is the one setting the
                 app cannot work without, and this row is also the fix for it. */
              valueTone={setupComplete ? 'quiet' : 'alert'}
              onPress={() => setEditingServices(true)}
            />
          </>
        ) : (
          <>
            <SectionHeader>Your setup</SectionHeader>
            <Row
              icon={<GlobeIcon size={25} color={ICON} />}
              label="Finish setting up"
              onPress={() => router.push('/country')}
            />
          </>
        )}

        {isGuest ? (
          <>
            <SectionHeader>Account</SectionHeader>
            {/*
              The whole of what an account buys, in one line, on the screen where someone
              has gone looking for their settings. Both rows go through beginConversion so
              the country and services chosen as a guest travel to the new account.
            */}
            {/*
              THE ONE FILLED BUTTON ON THIS SCREEN, and the only thing here that is not a
              row. Adam's call, 2026-09-22: as a row among rows it read as one more setting,
              when it is the single thing a guest came to this screen to do.

              It keeps the gutter rather than pulling out to the page edge like the rows
              above it — a full-bleed pill would read as a bar across the screen, and the
              20pt inset is what makes it a button sitting on the ground.
            */}
            <Pressable
              onPress={() => void toAccount()}
              accessibilityRole="button"
              accessibilityLabel="Create account"
              style={({ pressed }) => [styles.createAccount, pressed && styles.pressed]}
            >
              <Text style={styles.createAccountLabel}>Create account</Text>
            </Pressable>
            {/* A padlock, not the sign-out arrow: the arrow means leaving, and this row
                is the way IN. The padlock is unused elsewhere in a guest's Profile, so
                nothing on this screen carries the same drawing twice. */}
            <Row
              icon={<LockIcon size={25} color={ICON} />}
              label="Log in"
              onPress={() => void toAccount('login')}
            />
          </>
        ) : hasPassword ? (
          <>
            <SectionHeader>Account</SectionHeader>
            <Row
              icon={<LockIcon size={25} color={ICON} />}
              label="Change password"
              onPress={() => router.push('/change-password')}
            />
          </>
        ) : null}

        {/*
          Outside the `profile` branch above on purpose: what the app collects and how to
          get help are answerable to anyone signed in, including an account that never
          finished setting up.

          Both rows hand the reader to the browser, so both carry the arrow-out rather than
          a chevron — the reference's own distinction, and the first place in this app that
          has needed it.
        */}
        <SectionHeader>Resources</SectionHeader>
        <Row
          icon={<ShieldCheckIcon size={25} color={ICON} />}
          label="Privacy policy"
          leads="away"
          onPress={() => openPage(PRIVACY_URL, 'privacy policy')}
        />
        <Row
          icon={<LifebuoyIcon size={25} color={ICON} />}
          label="Support"
          leads="away"
          onPress={() => openPage(SUPPORT_URL, 'support page')}
        />
        {/*
          The consent-withdrawal entry point AdMob calls "the revocation link". Present only
          where Google says consent applies, so most users never see it — which is why it is
          keyed on `adPrivacy` rather than rendered always and disabled.

          `leads="screen"` because Google's SDK presents its own form over the app and the
          user comes back here afterwards: not a browser hand-off, not an action in place.

          ⚠ THE ICON IS A PLACEHOLDER. Every other mark in this screen is a filled Phosphor
          glyph at a 256 box, and re-using ShieldCheck puts the same drawing twice in one
          section. It needs its own — see CLAUDE.md, Adam supplies the SVG and it is
          transcribed, the way ShuffleIcon was.
        */}
        {adPrivacy ? (
          <Row
            icon={<ShieldCheckIcon size={25} color={ICON} />}
            label="Ad privacy settings"
            leads="screen"
            onPress={() => {
              void showAdPrivacyOptions().catch(() =>
                announce('Could not open ad privacy settings.'),
              );
            }}
          />
        ) : null}

        {/*
          Apart, under no header, exactly as the reference leaves Sign Out. Neither takes a
          chevron: a chevron promises another screen, and these are things that happen.
        */}
        {__DEV__ && isGuest ? (
          <View style={styles.exit}>
            <Row
              icon={<TrashIcon size={25} color={brand.primary} />}
              label="Reset guest (dev only)"
              value="Back to welcome"
              tone="destructive"
              leads="nowhere"
              onPress={() => void resetGuest()}
            />
          </View>
        ) : null}

        {/*
          ⚠ NEITHER OF THESE IS SHOWN TO A GUEST, and both for the same reason: there is no
          account behind them. "Sign out" would abandon the anonymous session that holds
          their country, services and history, with no credentials anywhere that could ever
          get it back — a one-tap, irreversible loss wearing the label of the most routine
          control on the screen. "Delete account" would offer to destroy something they were
          never told they had. The guest rows above are what this space is for instead.
        */}
        {isGuest ? null : (
          <View style={styles.exit}>
            <Row
              icon={<SignOutIcon size={25} color={ICON} />}
              label="Sign out"
              leads="nowhere"
              onPress={() => void signOut()}
            />
            <Row
              icon={<TrashIcon size={25} color={brand.primary} />}
              label="Delete account"
              tone="destructive"
              leads="nowhere"
              onPress={() => setConfirmingDelete(true)}
            />
          </View>
        )}

        <View style={styles.footer}>
          <CouchMark size={32} color="rgba(255,255,255,0.22)" />
          <Text style={styles.version}>
            Version {Constants.expoConfig?.version ?? '1.0.0'}
          </Text>

          {/* Quiet, and last on the screen — it is a credit, not something to read. But it
              is required by both sources' licences, so it is not optional. Adam's copy to
              settle; the two source names and "CC BY-SA" are the parts that must survive. */}
          <View style={styles.credits}>
            <Text style={styles.credit}>
              Streaming data by{' '}
              <Text style={styles.creditLink} onPress={() => openPage(MOTN_URL, 'page')}>
                Movie of the Night
              </Text>
            </Text>
            <Text style={styles.credit}>
              Some descriptions adapted from{' '}
              <Text style={styles.creditLink} onPress={() => openPage(WIKIPEDIA_URL, 'page')}>
                Wikipedia
              </Text>
              , used under{' '}
              <Text style={styles.creditLink} onPress={() => openPage(CC_BY_SA_URL, 'license')}>
                CC BY-SA 4.0
              </Text>
            </Text>
          </View>
        </View>
      </ScrollView>

      <CountryPicker
        visible={picking}
        codes={countryCodes}
        selected={profile?.country_code ?? null}
        onSelect={(code) => void onCountry(code)}
        onClose={() => setPicking(false)}
      />

      <ServicesSheet
        visible={editingServices}
        userId={userId}
        countryCode={profile?.country_code ?? null}
        onClose={() => {
          setEditingServices(false);
          void refresh();
        }}
      />

      <DeleteAccountSheet
        visible={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
      />

      <Toast toast={toast} bottom={insets.bottom + 96} gutter={PAGE} />
    </View>
  );
}

const ICON = 'rgba(255,255,255,0.78)';
/** The trailing glyph, quieter than the icon: it is a signpost, not part of the label. */
const TRAILING = 'rgba(255,255,255,0.3)';

function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.sectionHeader}>
      {children}
    </Text>
  );
}

/**
 * One settings row: outlined glyph, label, an optional value, and a trailing glyph.
 *
 * That trailing glyph is the only thing on the row that says what tapping it will do, and
 * the reference draws three of them — a chevron to another screen, an arrow-out to the
 * browser, and nothing at all on Sign Out. All three are used here; see `leads`.
 */
function Row({
  icon,
  label,
  value,
  valueTone = 'quiet',
  tone = 'normal',
  leads = 'screen',
  onPress,
}: {
  icon: ReactNode;
  label: string;
  value?: string;
  valueTone?: 'quiet' | 'alert';
  tone?: 'normal' | 'destructive';
  /**
   * Where tapping this row takes you, which is what decides the trailing glyph:
   * `screen` another screen in the app, `away` out to the browser, `nowhere` for an
   * action that happens in place. One prop rather than two booleans, because "chevron
   * AND arrow-out" is not a state the reference has.
   */
  leads?: 'screen' | 'away' | 'nowhere';
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowIcon}>{icon}</View>
      {/* Single-line, both of them. "Streaming services" is long enough to wrap on a narrow
          viewport, and a row that reflows to two lines breaks the rhythm of the whole
          column. Ellipsising is the cleaner failure, and the value never gives up space. */}
      <Text
        numberOfLines={1}
        style={[styles.rowLabel, tone === 'destructive' && styles.rowLabelDestructive]}
      >
        {label}
      </Text>
      {value ? (
        <Text
          numberOfLines={1}
          style={[styles.rowValue, valueTone === 'alert' && styles.rowValueAlert]}
        >
          {value}
        </Text>
      ) : null}
      {leads === 'screen' ? (
        <ChevronRightIcon size={20} color={TRAILING} />
      ) : leads === 'away' ? (
        /* Optically smaller than the chevron: the arrow fills its box corner to corner
           while the chevron is mostly empty space, so equal sizes read unequal. */
        <ArrowUpRightIcon size={18} color={TRAILING} />
      ) : null}
    </Pressable>
  );
}

/**
 * Editing the services, in the grid onboarding already uses. Writes land as tiles are
 * tapped, exactly as they do there, so closing the sheet is not a save and there is
 * nothing to lose by dismissing it.
 */
function ServicesSheet({
  visible,
  userId,
  countryCode,
  onClose,
}: {
  visible: boolean;
  userId: string | null;
  countryCode: string | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const [services, setServices] = useState<Service[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !userId || !countryCode) return;
    Promise.all([servicesFor(countryCode), currentServices(userId)])
      .then(([list, mine]) => {
        setServices(list);
        setChosen(new Set(mine));
      })
      .catch((e: unknown) =>
        setError(humanError(e, 'Could not load streaming services.')),
      );
  }, [visible, userId, countryCode]);

  async function toggle(id: string) {
    if (!userId) return;
    const next = new Set(chosen);
    const removing = next.has(id);
    if (removing) next.delete(id);
    else next.add(id);
    setChosen(next);
    setError(null);
    try {
      if (removing) await removeService(userId, id);
      else await addService(userId, id);
    } catch (e) {
      setChosen(chosen);
      setError(humanError(e, 'Could not save that. Try again.'));
    }
  }

  return (
    <Modal
      visible={visible}
      animationType={desktop ? 'fade' : 'slide'}
      transparent={desktop}
      onRequestClose={onClose}
    >
      <View style={desktop ? desk.overlay : styles.fill}>
        <View
          style={[
            styles.sheetRoot,
            desktop ? desk.servicesDialog : { paddingTop: topPad(insets.top) },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              Streaming services
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Done"
              hitSlop={16}
              style={({ pressed }) => [styles.done, pressed && styles.pressed]}
            >
              <Text style={styles.doneLabel}>Done</Text>
            </Pressable>
          </View>

          {/*
            The padding lives HERE, on the content, not on the ScrollView's frame — see the
            note on `sheetRoot`. Moving it back up clips the checkmark again.
          */}
          <ScrollView
            style={desktop ? desk.dialogScroll : undefined}
            contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + 24 }]}
          >
            <ServiceGrid services={services} chosen={chosen} onToggle={(id) => void toggle(id)} />
            {error ? (
              <Text accessibilityLiveRegion="polite" style={styles.sheetError}>
                {error}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The word that has to be typed.
 *
 * ⚠ CAPS ARE DELIBERATE AND ADAM ASKED FOR THEM — 2026-09-07. This is the one deliberate
 * exception to the no-all-caps rule in CLAUDE.md, in the same way the quiz's emoji are the
 * exception to no-emoji. Do NOT "fix" it back to sentence case.
 *
 * The match is EXACT — capitals included — because a confirmation that quietly accepts
 * "delete" is not asking for the thing it printed. The field is set to auto-capitalise so
 * a phone keyboard produces the right case without the user fighting it; on web it costs
 * a held shift, which is the friction this control exists to add.
 */
const CONFIRM_WORD = 'DELETE';

/**
 * Deleting the account, behind a typed confirmation.
 *
 * WHY TYPING AND NOT A PASSWORD. Re-entering a password is the stronger proof, and it is
 * impossible for a Google account without building a whole re-authentication hop first —
 * so it would be a different flow per provider for the one action that must never be
 * provider-specific. Typing the word is uniform, and it is friction that a mis-tap cannot
 * produce.
 *
 * There is no navigation on success. Clearing the local session flips the provider to
 * signed-out and the root gate routes to welcome on its own; steering manually here would
 * race it.
 */
function DeleteAccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // EXACT, case and all. Adam's call: if the screen asks for DELETE then "delete" is not
  // it, and the capitals are part of the friction rather than decoration on the label.
  const ready = typed.trim() === CONFIRM_WORD && !busy;

  function close() {
    setTyped('');
    setError(null);
    onClose();
  }

  async function onDelete() {
    if (!ready) return;
    setError(null);
    setBusy(true);
    try {
      await deleteAccount();
    } catch (e) {
      setError(humanError(e, 'Could not delete your account. Try again.'));
      setBusy(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType={desktop ? 'fade' : 'slide'}
      transparent
      onRequestClose={close}
    >
      <View style={[styles.scrim, desktop && desk.scrim]}>
        <View
          style={[styles.panel, desktop ? desk.panel : { paddingBottom: insets.bottom + 20 }]}
        >
          <Text accessibilityRole="header" style={styles.panelTitle}>
            Delete your account?
          </Text>
          <Text style={styles.panelBody}>
            This removes your profile, your library, and everything the app has learned
            about what you like. It cannot be undone.
          </Text>

          <Text style={styles.panelLabel}>Type {CONFIRM_WORD} to confirm</Text>
          <TextField
            value={typed}
            onChangeText={setTyped}
            accessibilityLabel={`Type ${CONFIRM_WORD} to confirm`}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
          />

          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.panelError}>
              {error}
            </Text>
          ) : null}

          <Pressable
            onPress={() => void onDelete()}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityLabel="Delete account"
            accessibilityState={{ disabled: !ready }}
            style={({ pressed }) => [
              styles.destructive,
              !ready && styles.destructiveOff,
              pressed && ready && styles.pressed,
            ]}
          >
            <Text style={[styles.destructiveLabel, !ready && styles.destructiveLabelOff]}>
              {busy ? 'Deleting' : 'Delete account'}
            </Text>
          </Pressable>

          <Pressable
            onPress={close}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
          >
            <Text style={styles.cancelLabel}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ground },
  fill: { flex: 1 },
  body: { paddingHorizontal: PAGE },

  screenTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 26,
  },

  identity: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 12 },
  monogram: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#242424',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramLetter: { color: '#fff', fontSize: 23, fontWeight: '600' },
  identityText: { flex: 1 },
  name: { color: '#fff', fontSize: 25, fontWeight: '700', letterSpacing: -0.4 },
  email: { color: 'rgba(255,255,255,0.42)', fontSize: 15, marginTop: 2 },

  // The reference's rhythm: a lot of air above a section header, very little below it,
  // so the header belongs to the rows under it rather than floating between two groups.
  sectionHeader: {
    color: 'rgba(255,255,255,0.42)',
    fontSize: 13.5,
    fontWeight: '600',
    marginTop: 34,
    marginBottom: 2,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    // Pulled out to the page edge so the pressed state reads as a full-width row rather
    // than a floating block, while the icon still starts on the 20pt gutter.
    marginHorizontal: -PAGE,
    paddingHorizontal: PAGE,
    gap: 15,
  },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  rowIcon: { width: 25, alignItems: 'center' },
  rowLabel: { flex: 1, color: '#fff', fontSize: 19, fontWeight: '600', letterSpacing: -0.2 },
  rowLabelDestructive: { color: brand.primary },
  rowValue: { flexShrink: 0, color: 'rgba(255,255,255,0.42)', fontSize: 15.5, fontWeight: '500' },
  rowValueAlert: { color: brand.primary },

  exit: { marginTop: 40 },

  footer: { alignItems: 'center', marginTop: 52, gap: 8 },
  version: { color: 'rgba(255,255,255,0.28)', fontSize: 12.5, fontWeight: '500' },
  credits: { marginTop: 14, gap: 3, paddingHorizontal: 8 },
  credit: {
    color: 'rgba(255,255,255,0.26)',
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
  },
  // Underlined rather than coloured: brand red here would pull the eye to the quietest
  // thing on the screen, and these only need to read as tappable.
  creditLink: { color: 'rgba(255,255,255,0.42)', textDecorationLine: 'underline' },

  // ---- the services sheet ----
  /**
   * ⚠ THE HORIZONTAL PADDING IS NOT ON THIS VIEW, AND MUST NOT GO BACK ON IT.
   *
   * A ScrollView on iOS is a UIScrollView with `clipsToBounds = YES`, so it clips content
   * to its FRAME. Padding here shrinks that frame, which put the clip boundary 20pt inside
   * the screen — and the selected-service badge, which deliberately overhangs its tile's
   * corner, was cut by it on the right-hand column. Two earlier fixes missed because they
   * changed the grid and the tile, neither of which was ever the boundary.
   *
   * `FormStep` already does it correctly, which is why the same grid never clipped during
   * onboarding: it leaves the ScrollView full-width and puts the padding in
   * `contentContainerStyle`. Same pattern here — the header carries its own, and the
   * scrolling content carries its own.
   */
  sheetRoot: { flex: 1, backgroundColor: ground },
  sheetBody: { paddingHorizontal: PAGE },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
    paddingBottom: 14,
    paddingHorizontal: PAGE,
  },
  sheetTitle: { flex: 1, color: '#fff', fontSize: 24, fontWeight: '600', letterSpacing: -0.3 },
  done: { paddingVertical: 4, paddingLeft: 8 },
  doneLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  sheetError: { color: '#F0836F', fontSize: 13.5, marginTop: 6 },

  // ---- the delete confirmation ----
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  panel: {
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: PAGE,
    paddingTop: 26,
  },
  panelTitle: { color: '#fff', fontSize: 24, fontWeight: '700', letterSpacing: -0.4 },
  panelBody: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 15,
    lineHeight: 21,
    marginTop: 10,
    marginBottom: 22,
  },
  panelLabel: {
    color: 'rgba(255,255,255,0.42)',
    fontSize: 13.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  panelError: { color: '#F0836F', fontSize: 13.5, marginTop: 10 },
  destructive: {
    height: 52,
    borderRadius: 14,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
  },
  destructiveOff: { backgroundColor: '#3A2022' },
  destructiveLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
  destructiveLabelOff: { color: 'rgba(255,255,255,0.35)' },
  cancel: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 24, marginTop: 4 },
  cancelLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.75 },

  createAccount: {
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.primary,
    marginTop: 10,
    marginBottom: 6,
  },
  createAccountLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
});

const desk = StyleSheet.create({
  screenTitle: {
    textAlign: 'left',
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.8,
    marginBottom: 32,
  },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  // Longhands, not `flex`: sheetRoot's `flex: 1` would otherwise leave a 0% basis on web
  // and collapse the dialog to its padding — the country picker's bug.
  servicesDialog: {
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 'auto',
    width: 560,
    maxHeight: '85%',
    paddingTop: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  dialogScroll: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  scrim: { justifyContent: 'center', alignItems: 'center' },
  panel: { width: 460, borderRadius: 20, paddingBottom: 24 },
});
