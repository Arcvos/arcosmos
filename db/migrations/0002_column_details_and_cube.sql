-- Per-column details that some sources declare: null markers, value limits, the
-- byte range in a fixed-width file, and whether values were kept as exact decimals.
alter table catalog_columns
    add column details jsonb not null default '{}';

-- 3D proximity search: points in heliocentric Cartesian coordinates, indexed with GiST.
-- cube is a trusted extension, so the database owner can create it.
create extension if not exists cube;
