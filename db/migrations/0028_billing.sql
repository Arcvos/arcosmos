-- Billing: accounts' Stripe customers and subscriptions (api/src/billing/).
--
-- A plan is sold through Stripe Prices, named here by their lookup keys (`starter_monthly`)
-- rather than their ids, so the same rows serve the sandbox and live mode, whose ids differ.
-- The API's webhook (/webhooks/stripe) keeps each account's subscriptions here, as Stripe holds
-- them, and sets accounts.plan_id from those that grant a plan. An account with no
-- subscription keeps the plan it was given by hand (`pnpm ingest plan`), such as a pilot.

-- What can be bought: each Stripe Price's lookup key, the plan it grants, and how often it bills.
create table plan_prices (
    lookup_key  text primary key check (lookup_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    plan_id     text not null references plans (id),
    "interval"  text not null check ("interval" in ('month', 'year')),
    -- Offered on the pricing page. An institution's price is sold by invoice instead.
    offered     boolean not null default true
);
-- One price on offer per plan and interval, which the pricing page sells.
create unique index plan_prices_offered on plan_prices (plan_id, "interval") where offered;

insert into plan_prices (lookup_key, plan_id, "interval") values
    ('starter_monthly', 'starter', 'month'),
    ('starter_yearly',  'starter', 'year'),
    ('pro_monthly',     'pro',     'month'),
    ('pro_yearly',      'pro',     'year');

-- The Stripe customer that pays for an account. Made at the account's first checkout, or
-- linked by the webhook when a customer made in Stripe's dashboard names the account in its
-- metadata (`arcosmos_account`), as a university's is.
create table billing_customers (
    account_id   uuid        primary key references accounts (id) on delete cascade,
    customer_id  text        not null unique check (customer_id ~ '^cus_[A-Za-z0-9]+$'),
    livemode     boolean     not null,
    created_at   timestamptz not null default now()
);

-- Each subscription as Stripe last gave it to the webhook. Rows are never written from an
-- event's own copy, which can be older than one handled before it: the webhook reads the
-- subscription from Stripe while it holds the account's row (api/src/billing/sync.ts).
create table billing_subscriptions (
    id                    text        primary key check (id ~ '^sub_[A-Za-z0-9]+$'),
    account_id            uuid        not null references accounts (id) on delete cascade,
    -- Stripe's: active, trialing, past_due, incomplete, incomplete_expired, unpaid, canceled, paused.
    status                text        not null check (char_length(status) between 1 and 40),
    -- The price's lookup key, and the plan it grants. Null for a price this database doesn't sell.
    lookup_key            text,
    plan_id               text        references plans (id),
    current_period_end    timestamptz,
    cancel_at_period_end  boolean     not null default false,
    -- When it ends or ended, if it is set to.
    ends_at               timestamptz,
    livemode              boolean     not null,
    updated_at            timestamptz not null default now()
);
create index billing_subscriptions_account on billing_subscriptions (account_id);

-- Events already handled, so a delivery Stripe repeats does nothing more. Handling one twice
-- would be harmless anyway: the webhook reads the subscription afresh each time.
create table stripe_events (
    id           text        primary key check (id ~ '^evt_[A-Za-z0-9]+$'),
    type         text        not null,
    received_at  timestamptz not null default now()
);

select grant_api_writes('insert', 'billing_customers');
select grant_api_writes('insert, update', 'billing_subscriptions');
select grant_api_writes('insert', 'stripe_events');
-- The webhook sets accounts.plan_id, which 0012 already lets the API update.
