-- The classroom: professors' classes, the labs they assign, and what their students answer.
--
-- A lab on its own keeps a student's answers in their browser and sends nothing. An
-- assignment is a link a professor makes for one class and one activity, and only work done
-- through that link is kept here (api/src/classroom/).
--
-- Students have no accounts. A sitting is one student's run through an assignment, known only
-- by a random id their browser holds: no name, address or device is stored with it, so the
-- professor sees what a class answered, never who.
--
-- A lab's questions live in the private repo, so the database knows a lab, an activity and a
-- step only by their ids. The website checks them against the labs it has.
--
-- Everything belongs to an account and is deleted with it.

-- Accounts that may use the dashboard and read the answer keys. Approved by hand
-- (`pnpm ingest instructor`), since nothing else tells a professor from a student who signs in.
create table instructors (
    account_id   uuid        primary key references accounts (id) on delete cascade,
    -- The name students see beside the class. Null: the account's own name.
    shown_name   text        check (char_length(shown_name) between 1 and 100),
    school       text        check (char_length(school) between 1 and 200),
    approved_at  timestamptz not null default now()
);

create table lab_classes (
    id          uuid        primary key default gen_random_uuid(),
    account_id  uuid        not null references accounts (id) on delete cascade,
    -- 'Stars and Galaxies'
    name        text        not null check (char_length(name) between 1 and 80),
    -- 'ASTR 102, Section 1': what tells two sections of one course apart.
    section     text        check (char_length(section) between 1 and 80),
    created_at  timestamptz not null default now()
);
create index lab_classes_account on lab_classes (account_id, created_at);

create table lab_assignments (
    id          uuid        primary key default gen_random_uuid(),
    class_id    uuid        not null references lab_classes (id) on delete cascade,
    -- What the student link carries (/a/<code>). Random, so one can't be guessed from another.
    code        text        not null unique check (code ~ '^[a-z0-9]{8}$'),
    lab         text        not null check (lab ~ '^[a-z0-9-]{1,64}$'),
    activity    text        not null check (activity ~ '^[a-z0-9-]{1,64}$'),
    -- A day, not an instant: shown to students, never enforced.
    due_on      date,
    -- Once set, the link takes no new students and no more answers.
    closed_at   timestamptz,
    created_at  timestamptz not null default now()
);
create index lab_assignments_class on lab_assignments (class_id, created_at);

create table lab_sittings (
    -- Random, and the only thing that lets a browser add answers to it.
    id             uuid        primary key default gen_random_uuid(),
    assignment_id  uuid        not null references lab_assignments (id) on delete cascade,
    started_at     timestamptz not null default now(),
    -- When every question had been answered.
    finished_at    timestamptz
);
create index lab_sittings_assignment on lab_sittings (assignment_id, started_at);

-- One row per question a sitting has answered: the first answer, which shows what a student
-- thought before the lab told them, and the latest.
create table lab_answers (
    sitting_id     uuid        not null references lab_sittings (id) on delete cascade,
    step           text        not null check (step ~ '^[a-z0-9-]{1,64}$'),
    -- As the student saw it written, such as 'Upper left' or '52 percent'.
    first_answer   text        not null check (char_length(first_answer) <= 4000),
    first_verdict  text        not null
        check (first_verdict in ('correct', 'incorrect', 'revealed', 'recorded')),
    -- What the website needs to draw the answer, such as a number or a box's corners.
    first_data     jsonb       check (octet_length(first_data::text) <= 4000),
    answer         text        not null check (char_length(answer) <= 4000),
    verdict        text        not null
        check (verdict in ('correct', 'incorrect', 'revealed', 'recorded')),
    tries          integer     not null check (tries between 1 and 1000),
    answered_at    timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    primary key (sitting_id, step)
);

select grant_api_writes('insert, update, delete', 'lab_classes, lab_assignments');
select grant_api_writes('insert, update', 'lab_sittings, lab_answers');
