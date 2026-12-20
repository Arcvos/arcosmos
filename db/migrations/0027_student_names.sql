-- Student names, for a class whose professor asks for them. Off by default: a class made
-- before this, or without the switch, stays as anonymous as 0026 describes.
--
-- A name is what a student typed to start. It belongs to their sitting, which is how the
-- professor sees who finished and what each one answered. The answers stay apart from it:
-- deleting a name leaves them, as anonymous as any other.
--
-- A name goes in one of three ways, each taking `student_id` with it:
--   six months after the student started (api/src/classroom/names.ts, daily);
--   when the professor stops asking the class for names;
--   with the sitting, when the professor deletes that student's answers.

alter table lab_classes
    -- Students who start from now on type their name first.
    add column names boolean not null default false;

alter table lab_sittings
    add column first_name text check (char_length(first_name) between 1 and 60),
    add column last_name  text check (char_length(last_name) between 1 and 60),
    -- What the professor's pages call this student. Never the sitting's own id, which is what
    -- lets a browser add answers to it.
    add column student_id uuid unique,
    add constraint lab_sittings_named check (num_nonnulls(first_name, last_name, student_id) in (0, 3));

-- The latest answer's own data, as first_data is the first's: one student's page says what kind
-- of answer each was ("Boxed the red dwarfs instead", then "Boxed the white dwarfs").
alter table lab_answers
    add column data jsonb check (octet_length(data::text) <= 4000);

-- For the daily deletion, which reads only the sittings that still have a name.
create index lab_sittings_names on lab_sittings (started_at) where student_id is not null;

-- A professor may delete one student's answers.
select grant_api_writes('delete', 'lab_sittings');
