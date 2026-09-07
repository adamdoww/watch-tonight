-- The third wordmark: the one for a LIGHT surface.
--
-- The API ships three per service and each is drawn for a different ground:
--
--   darkThemeImage   light glyphs, for a dark ground   -> service.logo_url
--   whiteImage       pure white, for a coloured ground -> service.logo_white_url
--   lightThemeImage  dark glyphs, for a light ground   -> this column
--
-- Adam moved "Open in ..." from brand red to WHITE on 2026-09-07, and neither stored mark
-- survives that: the dark-theme one is light-coloured and the white one is white, so both
-- disappear on a white button. Every change of button colour changes which mark is correct,
-- which is exactly why all three are worth storing once rather than guessing each time.
--
-- Note the upstream naming is the opposite of what it sounds like: lightThemeImage is for a
-- LIGHT background, so its glyphs are dark. Named here for the surface it goes ON.
alter table service add column logo_on_light_url text;

comment on column service.logo_on_light_url is
  'imageSet.lightThemeImage — dark glyphs, for placing on a white or light surface. '
  'logo_url is for the near-black ground; logo_white_url is for a coloured one.';
