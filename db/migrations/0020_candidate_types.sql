-- What a SIMBAD candidate type is a candidate for, as a canonical type.
--
-- simbad_object_type maps every candidate type to null, so that nothing is typed as what
-- it only might be. But about 1.96 million SIMBAD objects have a candidate main type under
-- `*`: Aldebaran is `LP?` (a candidate long-period variable), Stephenson 2-18 `s?r` (a
-- candidate red supergiant). Their doubt is what kind of star they are, not whether they
-- are one, and SIMBAD's other types for them say so: both are also typed `*`, confirmed.
-- Untyped, the apps called them unclassified and drew no star.
--
-- So identity sync gives an object whose main type is a candidate the canonical type of
-- what it's a candidate for, when one of its confirmed types maps to that same canonical
-- type. Aldebaran's `LP?` is a candidate `LP*`, a star, and its `*` is a star: it is a
-- star. A planet candidate (`Pl?`) stays untyped unless SIMBAD also types it a planet,
-- whatever its other types. About 1.79 million of the 1.96 million become stars.
--
-- A candidate's path ends with the type it's a candidate for (`* > Ma* > sg* > s*r` for
-- `s?r`, `G` for `G?`), as GET /types reads it, so that type is mapped as confirmed.

create function simbad_candidate_type(path text) returns text
language sql immutable parallel safe as $fn$
    select simbad_object_type(regexp_replace(path, '^.* > ', ''), path, 0)
$fn$;
