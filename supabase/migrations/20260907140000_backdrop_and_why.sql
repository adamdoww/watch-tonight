-- Two things the watching-tonight screen needs and nothing stored.
--
-- 1. THE BACKDROP. The API returns FOUR images per show and the catalog keeps one. Measured
--    on 2026-08-31: verticalPoster (w240-w720, the only one stored), horizontalPoster
--    (w360-w1440), verticalBackdrop (720x1558), horizontalBackdrop (1080x607). They arrive
--    in the same response the populate already pays for, so capturing them costs NO extra
--    requests — a column and a line in the mapper. This is the column half of open item 9.
--
--    WHY IT MATTERS HERE, in numbers: the stored poster is 480px wide, so on a 3x display
--    it is only crisp up to 480/3 = 160pt. Any full-width image built from it is an upscale
--    and looks like one. horizontalBackdrop at 1080px across a 402pt band is about 1.1x —
--    essentially sharp. There is no way to make the watching screen's background look right
--    without it.
--
--    This does NOT reverse "a backdrop cannot replace a poster". It is not replacing one:
--    the poster sits in front of it, sharp, at a size its pixels support.
alter table movie add column backdrop_url text;

comment on column movie.backdrop_url is
  'imageSet.horizontalBackdrop, largest available width. Decoration only — never the sole '
  'identification of a movie, because a backdrop is an unlabelled frame grab.';

-- 2. THE WHY LINE, carried onto the commitment.
--
--    It is generated per quiz session and lives on quiz_session.picks, which the watching
--    screen cannot reach: that screen is addressed by movie id and is reloadable, so it has
--    no session to read from. Denormalising it onto the row is right rather than lazy — the
--    sentence belongs to THIS commitment, made on THIS night, and if the same movie is
--    committed to again after a different quiz it should carry that quiz's reason, not this
--    one's.
alter table user_movie add column why text;

comment on column user_movie.why is
  'The AI reason shown when this movie was chosen. Captured at commit time because '
  'quiz_session is not reachable from a screen addressed by movie id.';
