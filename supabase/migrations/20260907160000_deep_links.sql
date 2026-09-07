-- "Open in HBO Max" — the link that finishes the job the app exists for.
--
-- WHAT MAKES THIS WORK, and it is simpler than it sounds: the API's streamingOptions each
-- carry an ordinary https `link`, not a custom scheme. Measured against /shows/426:
--
--   hbo    subscription  https://play.hbomax.com/movie/e7dc7b3a-...
--                        videoLink: https://play.hbomax.com/video/watch/07323549-...
--   prime  addon         https://www.primevideo.com/detail/0P3ONZ4IHQ75ZC4ZMIZ9D4NE7Q
--   apple  buy           https://tv.apple.com/it/movie/dune/umc.cmc.2l7qj...
--
-- HBO Max, Prime Video and Apple TV all register those hosts as iOS Universal Links and
-- Android App Links, so the OS opens the installed app straight to that title and falls
-- back to the browser when it is not installed. Nothing app-side is needed beyond
-- Linking.openURL — no SDKs, no per-provider schemes, no registry to keep current. That is
-- exactly how the buttons on movieofthenight.com behave on a phone.
--
-- Costs no extra API requests: both fields arrive in the response the populate already
-- pays for. Same free ride as backdrop_url.
alter table availability add column link       text;
alter table availability add column video_link text;

comment on column availability.link is
  'streamingOptions[].link — the title''s page inside the provider. A universal/app link, '
  'so Linking.openURL opens the native app when installed.';
comment on column availability.video_link is
  'streamingOptions[].videoLink — straight into playback. Present on only some options '
  '(HBO had one for Dune, Prime and Apple did not), and deliberately NOT what the app opens: '
  'Adam''s call is the title page, so tapping never starts a stream unasked.';

-- The white wordmark, for a logo that has to sit on a coloured button.
--
-- service.logo_url stores darkThemeImage, which is drawn to sit on a DARK ground — Netflix's
-- is red, and on the brand-red button it would vanish entirely. The API also returns
-- imageSet.whiteImage, a pure-white version made for exactly this.
alter table service add column logo_white_url text;

comment on column service.logo_white_url is
  'imageSet.whiteImage. Use on any coloured or brand-red surface; logo_url (darkThemeImage) '
  'is for the near-black ground only.';
