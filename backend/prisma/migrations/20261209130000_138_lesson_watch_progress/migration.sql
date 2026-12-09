-- Watched video and audio, and where to resume (owner, 9 Dec 2026).
--
-- A video, audio or live-class recording lesson completes by itself once the
-- learner has watched enough of it (the course's setting, 90% unless changed),
-- counted in seconds actually played, so skipping to the end doesn't count.
-- The parts watched are kept with the learner's progress, so watching half on
-- a phone and half on a laptop adds up.
--
-- media_progress_json: what the player has reported, e.g.
--   {"watched": [[0, 312], [400, 590]], "durationSeconds": 600,
--    "joinedLiveAt": "2026-12-09T13:02:11Z"}
--   watched: the seconds played, as merged [start, end) ranges.
--   durationSeconds: the length the player reported.
--   joinedLiveAt: when the learner joined the live class from the lesson.
-- position_seconds: where the learner stopped, to resume from there.
--
-- Both start empty; existing progress is unchanged. They are part of the
-- learner's progress row, which app.erase_member() already deletes.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.lesson_progress
  ADD COLUMN media_progress_json jsonb,
  ADD COLUMN position_seconds integer CHECK (position_seconds IS NULL OR position_seconds >= 0);

COMMIT;
