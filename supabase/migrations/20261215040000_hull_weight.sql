-- Hull weight as the builder states it.
--
-- Builders publish displacement in pounds on their spec sheets, with an
-- asterisk saying the load it was measured at: dry (no fuel, water, crew or
-- gear), half load or full load. The same boat can differ by thousands of
-- pounds between the three, so the figure is never shown without its load
-- condition, and "unknown" is a real answer when the sheet doesn't say.
--
-- This is weight. The Coast Guard's gross and net tons in uscg_observations
-- measure enclosed volume, not weight, and stay separate.

create type public.load_condition as enum ('dry', 'half load', 'full load', 'unknown');

alter table public.hulls
  add column displacement_lb int check (displacement_lb between 500 and 2000000),
  add column displacement_condition public.load_condition,
  add column displacement_source text check (length(displacement_source) <= 200),  -- "Builder spec sheet, 2016"
  add constraint hulls_displacement_condition_given
    check ((displacement_lb is null) = (displacement_condition is null)),
  add constraint hulls_displacement_source_needs_weight
    check (displacement_source is null or displacement_lb is not null);
