import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { PRIVACY_URL, SUPPORT_URL } from '@/lib/links';
import { brand } from '@/theme/colors';
import { CouchMark } from '@/ui/CouchMark';
import { GoogleMark } from '@/ui/GoogleMark';
import { ChevronRightIcon, MinusIcon, PlusIcon } from '@/ui/icons';
import { PosterWallTilted } from '@/ui/PosterWall';

/**
 * The welcome screen on a desktop browser: a scrolling landing page after Disney+'s
 * signed-out site — hero, features, FAQ, footer, under a header that pins once you scroll.
 * Phones, and any window under DESKTOP_MIN_WIDTH, get the app's own welcome screen instead.
 *
 * ⚠ ALL COPY BELOW THE HERO IS PLACEHOLDER. Where it could be, it is lifted from the live
 * website and support page; Adam writes the final words. Never the word "pay" — his rule.
 */

const SUPPORT_EMAIL = 'support@watchtonightapp.com';
// Required wherever the data is shown, exactly as on Profile. See the note there.
const MOTN_URL = 'https://www.movieofthenight.com/';
const WIKIPEDIA_URL = 'https://en.wikipedia.org/';
const CC_BY_SA_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

const FEATURES = [
  'Answer five quick questions about what you want from tonight.',
  'Get three movies that are on your streaming services, in your country.',
  'Every pick tells you why it suits tonight.',
  'Turn a movie down with Not for me and it, and its sequels, are gone for good.',
];

const FAQ: { q: string; a: string[] }[] = [
  {
    q: 'What is Watch Tonight?',
    a: [
      'Three movies you can actually watch tonight, on the streaming services you already have. Answer five questions about what you are in the mood for, and it picks them.',
    ],
  },
  {
    q: 'Which streaming services does it work with?',
    a: [
      'Netflix, Prime Video, Disney+, HBO Max, Hulu, Apple TV and Paramount+.',
      'The app only ever suggests movies available on the services you have selected, in the country you have selected.',
    ],
  },
  {
    q: 'Which countries is it available in?',
    a: ['The United States and the United Kingdom.', 'More countries are being added soon.'],
  },
  { q: 'How much does it cost?', a: ['Nothing. Watch Tonight is free to use.'] },
  { q: 'What can I use it on?', a: ['iPhone, and your web browser.'] },
  {
    q: 'Can I delete my account?',
    a: [
      'Yes, at any time. Open Profile and choose Delete account.',
      'Deletion is immediate. Your profile, your library, your chosen services and your quiz history all go with it.',
    ],
  },
];

/** Static requires: Metro resolves them at build time. ⚠ Gitignored art, see .gitignore. */
const SCREENS = {
  quiz: require('@/assets/images/landing/quiz.webp'),
  picks: require('@/assets/images/landing/picks.webp'),
  why: require('@/assets/images/landing/why.webp'),
};
/** The App Store screenshots are 1320x2868. */
const SCREEN_RATIO = 2868 / 1320;

const CONTENT_MAX = 1280;
const HEADER_HEIGHT = 88;

type Props = {
  onSignup: () => void;
  onLogin: () => void;
  onGoogle: () => void;
  notice: string | null;
};

export function Landing({ onSignup, onLogin, onGoogle, notice }: Props) {
  const { width, height } = useWindowDimensions();
  const scroller = useRef<ScrollView>(null);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState<number[]>([]);

  // Sizes follow the window, bounded so a 1024 laptop and a 2560 monitor both hold.
  const gutter = Math.round(Math.max(64, width * 0.056));
  const markWidth = Math.round(Math.min(190, Math.max(130, width * 0.1)));
  const taglineSize = Math.round(Math.min(68, Math.max(44, width * 0.036)));
  const headingSize = Math.round(Math.min(52, Math.max(36, width * 0.028)));
  const content = Math.min(width - gutter * 2, CONTENT_MAX);
  // The three phones are drawn for a 560-wide column and shrink with it below that.
  const phoneScale = Math.min(1, (content - 64) / 2 / 560);

  function toggle(i: number) {
    setOpen((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]));
  }

  return (
    <View style={s.root}>
      <ScrollView
        ref={scroller}
        scrollEventThrottle={16}
        // The header takes the logo and the second button once the hero's own have gone by.
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > height * 0.6)}
      >
        {/* Hero */}
        <View style={{ height }}>
          <PosterWallTilted />

          <View style={[s.heroColumn, { paddingLeft: gutter }]}>
            <CouchMark size={markWidth} color="#fff" />

            <Text
              accessibilityRole="header"
              style={[s.tagline, { fontSize: taglineSize, lineHeight: Math.round(taglineSize * 1.15) }]}
            >
              Stop scrolling.{'\n'}Watch Tonight.
            </Text>

            {/* No Apple button: this only renders on web, where isAppleAvailable() is false. */}
            <View style={s.heroActions}>
              <Pill label="Start for free" onPress={onSignup} filled />
              <Pill label="Continue with Google" onPress={onGoogle}>
                <GoogleMark size={22} />
              </Pill>
            </View>

            {notice ? (
              <Text accessibilityLiveRegion="polite" style={s.notice}>
                {notice}
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={() => scroller.current?.scrollTo({ y: height - HEADER_HEIGHT, animated: true })}
            accessibilityRole="button"
            accessibilityLabel="Scroll down"
            style={({ pressed }) => [s.scrollHint, { right: gutter }, pressed && s.pressed]}
          >
            <View style={s.chevronDown}>
              <ChevronRightIcon size={40} color="rgba(255, 255, 255, 0.75)" />
            </View>
          </Pressable>
        </View>

        {/* Features */}
        <View style={[s.section, { paddingHorizontal: gutter }]}>
          <View style={[s.features, { width: content }]}>
            <View style={s.half}>
              <Phones scale={phoneScale} />
            </View>
            <View style={s.half}>
              <Text accessibilityRole="header" style={[s.heading, { fontSize: headingSize }]}>
                Three movies you can actually watch tonight
              </Text>
              <View style={s.bullets}>
                {FEATURES.map((line) => (
                  <View key={line} style={s.bulletRow}>
                    <View style={s.bulletDot} />
                    <Text style={s.bulletText}>{line}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          <Pill label="Start for free" onPress={onSignup} filled large style={s.featuresCta} />
        </View>

        {/* FAQ */}
        <View style={[s.section, { paddingHorizontal: gutter }]}>
          <Text
            accessibilityRole="header"
            style={[s.heading, s.centered, { fontSize: headingSize }]}
          >
            Frequently asked questions
          </Text>

          <View style={[s.faq, { width: content }]}>
            {FAQ.map((item, i) => {
              const isOpen = open.includes(i);
              return (
                <View key={item.q} style={s.faqItem}>
                  <Pressable
                    onPress={() => toggle(i)}
                    accessibilityRole="button"
                    // Not accessibilityState: react-native-web does not emit aria-expanded from it.
                    aria-expanded={isOpen}
                    style={({ pressed }) => [s.faqRow, pressed && s.pressed]}
                  >
                    <Text style={s.faqQuestion}>{item.q}</Text>
                    {isOpen ? <MinusIcon size={30} /> : <PlusIcon size={30} />}
                  </Pressable>
                  {isOpen ? (
                    <View style={s.faqAnswer}>
                      {item.a.map((p) => (
                        <Text key={p} style={s.faqAnswerText}>
                          {p}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>

        {/* Footer */}
        <View style={s.footer}>
          <CouchMark size={72} color="#fff" />
          <View style={s.footerLinks}>
            <FooterLink label="Privacy policy" url={PRIVACY_URL} />
            <FooterLink label="Support" url={SUPPORT_URL} />
            <FooterLink label={SUPPORT_EMAIL} url={`mailto:${SUPPORT_EMAIL}`} />
          </View>
          <View style={s.credits}>
            <Text style={s.credit}>
              Streaming data by <CreditLink label="Movie of the Night" url={MOTN_URL} />
            </Text>
            <Text style={s.credit}>
              Some descriptions adapted from <CreditLink label="Wikipedia" url={WIKIPEDIA_URL} />,
              used under <CreditLink label="CC BY-SA 4.0" url={CC_BY_SA_URL} />
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Pinned over the scroller, not inside it. Transparent on the hero, which has its own
          logo and buttons; solid once those have scrolled away. */}
      <View
        style={[s.header, { paddingHorizontal: gutter }, scrolled && s.headerSolid]}
        pointerEvents="box-none"
      >
        {scrolled ? (
          <Pressable
            onPress={() => scroller.current?.scrollTo({ y: 0, animated: true })}
            accessibilityRole="button"
            accessibilityLabel="Back to top"
          >
            <CouchMark size={64} color="#fff" />
          </Pressable>
        ) : (
          <View />
        )}
        <View style={s.headerActions}>
          {scrolled ? <Pill label="Start for free" onPress={onSignup} filled small /> : null}
          <Pill label="Log in" onPress={onLogin} small dim />
        </View>
      </View>
    </View>
  );
}

function Pill({
  label,
  onPress,
  filled,
  large,
  small,
  dim,
  style,
  children,
}: {
  label: string;
  onPress: () => void;
  filled?: boolean;
  large?: boolean;
  small?: boolean;
  /** A dark wash behind an outlined pill, for when it sits over artwork. */
  dim?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.pill,
        large && s.pillLarge,
        small && s.pillSmall,
        filled ? s.filled : s.outlined,
        dim && s.dim,
        style,
        pressed && s.pressed,
      ]}
    >
      {children}
      <Text style={[s.pillLabel, large && s.pillLabelLarge, small && s.pillLabelSmall]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Picks in front, the quiz and why-this-one either side and behind it: the order a
 * night goes in, with the answer in the middle.
 */
function Phones({ scale }: { scale: number }) {
  const front = 270 * scale;
  const back = 230 * scale;
  return (
    <View style={{ width: 560 * scale, height: front * SCREEN_RATIO + 40 * scale }}>
      <Phone source={SCREENS.quiz} width={back} style={{ left: 0, top: 50 * scale }} />
      <Phone source={SCREENS.why} width={back} style={{ right: 0, top: 50 * scale }} />
      <Phone source={SCREENS.picks} width={front} style={{ left: (560 * scale - front) / 2, top: 0 }} />
    </View>
  );
}

function Phone({
  source,
  width,
  style,
}: {
  source: number;
  width: number;
  style: StyleProp<ViewStyle>;
}) {
  const bezel = width * 0.035;
  const radius = width * 0.15;
  return (
    <View
      style={[
        s.phone,
        { width, height: width * SCREEN_RATIO, padding: bezel, borderRadius: radius },
        style,
      ]}
    >
      <Image
        source={source}
        style={{ flex: 1, borderRadius: radius - bezel }}
        contentFit="cover"
        accessible={false}
      />
    </View>
  );
}

function FooterLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => Linking.openURL(url).catch(() => {})} accessibilityRole="link">
      {({ pressed }) => <Text style={[s.footerLink, pressed && s.pressed]}>{label}</Text>}
    </Pressable>
  );
}

function CreditLink({ label, url }: { label: string; url: string }) {
  return (
    <Text style={s.creditLink} onPress={() => Linking.openURL(url).catch(() => {})}>
      {label}
    </Text>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  pressed: { opacity: 0.7 },

  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerSolid: { backgroundColor: '#000' },
  headerActions: { flexDirection: 'row', gap: 12 },

  heroColumn: { flex: 1, justifyContent: 'center', alignItems: 'flex-start', maxWidth: 760 },
  tagline: { color: '#fff', fontWeight: '800', letterSpacing: -1, marginTop: 28 },
  heroActions: { flexDirection: 'row', gap: 16, marginTop: 44 },
  notice: { color: '#F0C9A0', fontSize: 15, marginTop: 16 },
  scrollHint: { position: 'absolute', bottom: 28, padding: 8 },
  chevronDown: { transform: [{ rotate: '90deg' }] },

  pill: {
    height: 56,
    minWidth: 220,
    paddingHorizontal: 32,
    borderRadius: 28,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLarge: { height: 64, minWidth: 360, borderRadius: 32 },
  pillSmall: { height: 44, minWidth: 0, paddingHorizontal: 24, borderRadius: 22 },
  filled: { backgroundColor: brand.primary },
  outlined: { borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.45)' },
  dim: { backgroundColor: 'rgba(0, 0, 0, 0.35)' },
  pillLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pillLabelLarge: { fontSize: 18 },
  pillLabelSmall: { fontSize: 16 },

  section: { alignItems: 'center', paddingVertical: 120 },
  heading: { color: '#fff', fontWeight: '800', letterSpacing: -0.8 },
  centered: { textAlign: 'center' },

  features: { flexDirection: 'row', alignItems: 'center', gap: 64 },
  half: { flex: 1, alignItems: 'center' },
  bullets: { alignSelf: 'stretch', marginTop: 36, gap: 22 },
  bulletRow: { flexDirection: 'row', gap: 16 },
  // Sits on the first line's x-height rather than the top of the box.
  bulletDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginTop: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.6)',
  },
  bulletText: { flex: 1, color: 'rgba(255, 255, 255, 0.86)', fontSize: 20, lineHeight: 31 },
  featuresCta: { marginTop: 96 },

  phone: {
    position: 'absolute',
    backgroundColor: '#000',
    borderWidth: 1.5,
    borderColor: '#3A3A3A',
    boxShadow: '0 30px 60px rgba(0, 0, 0, 0.7)',
  },

  faq: { marginTop: 48, gap: 12 },
  faqItem: { backgroundColor: '#1A1A1A', borderRadius: 12 },
  faqRow: {
    minHeight: 92,
    paddingHorizontal: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
  },
  faqQuestion: { flex: 1, color: '#fff', fontSize: 21, fontWeight: '600' },
  faqAnswer: { paddingHorizontal: 32, paddingBottom: 32, gap: 16, maxWidth: 900 },
  faqAnswerText: { color: '#B3B3B3', fontSize: 18, lineHeight: 28 },

  footer: { alignItems: 'center', paddingTop: 40, paddingBottom: 72, gap: 28 },
  footerLinks: { flexDirection: 'row', gap: 36 },
  footerLink: { color: '#9A9AA5', fontSize: 15 },
  credits: { alignItems: 'center', gap: 6 },
  credit: { color: 'rgba(255, 255, 255, 0.4)', fontSize: 13 },
  creditLink: { textDecorationLine: 'underline' },
});
