-- The brief and the build.
--
-- A custom boat is a builder's answer to an owner's brief: where she will
-- run, what she is for and who is aboard. And a custom yard improves hull to
-- hull rather than model year to model year. These three notes let a boat's
-- record carry that story, in the owner's and the builder's own words:
--
--   brief            what the owner asked for (home water, use, crew)
--   answer           how the builder met it, detail by detail
--   from_last_build  what changed from the yard's previous hull, and what stayed
--
-- All optional, plain text, kept short enough to sit on the back of a card.
-- Row-level security on hulls already covers them: owners and editors write,
-- owners, captains and editors read.

alter table public.hulls
  add column brief text check (length(brief) <= 600),
  add column answer text check (length(answer) <= 600),
  add column from_last_build text check (length(from_last_build) <= 600);
