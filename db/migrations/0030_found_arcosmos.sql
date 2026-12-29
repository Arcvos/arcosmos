-- How people found Arcosmos: the one question an account is asked, when it makes its first
-- API key (api/src/survey/, the site's /api-keys page). `pnpm ingest growth` counts the answers.
--
-- One row per account, for an answer or a skip, so nobody is asked twice. It goes with the
-- account.
create table account_found_arcosmos (
    account_id   uuid        primary key references accounts (id) on delete cascade,
    -- One of the API's list (FOUND_IN in api/src/survey/schemas.ts), which may grow, so only its
    -- form is checked here. Null when they skipped the question.
    source       text        check (source ~ '^[a-z][a-z_]{0,31}$'),
    -- What they typed after choosing "other".
    detail       text        check (char_length(detail) between 1 and 200),
    answered_at  timestamptz not null default now(),
    check (detail is null or source is not distinct from 'other')
);

-- An answer is never changed: the first one stands.
select grant_api_writes('insert', 'account_found_arcosmos');
