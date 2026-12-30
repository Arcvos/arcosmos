import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";
import type { Account, AccountUsage } from "api/rpc";
import { BillingCard } from "#/components/account/BillingCard";
import { DeleteAccountCard } from "#/components/account/DeleteAccountCard";
import { DailyRequestsChart } from "#/components/account/DailyRequestsChart";
import { formatCount, formatDate, formatDateTime } from "#/components/account/format";
import { AgreeToTerms } from "#/components/auth/AgreeToTerms";
import { SignInButtons } from "#/components/auth/SignInButtons";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { authClient } from "#/lib/auth-client";
import { getAccount } from "#/server/account";
import { getBilling } from "#/server/billing";
import { LINK } from "#/components/ui/looks";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Message } from "#/components/ui/message";
import { Method } from "#/components/docs/http";

interface AccountSearch {
  /** Back from Stripe's checkout, paid (api/src/billing/, success_url). */
  billing?: "success";
  /** Back from signing in again to delete the account (DeleteAccountCard). */
  delete?: true;
}

export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>): AccountSearch => ({
    billing: search.billing === "success" ? "success" : undefined,
    delete: search.delete === true ? true : undefined,
  }),
  loader: async () => {
    const [account, billing] = await Promise.all([getAccount(), getBilling()]);
    return { account, billing };
  },
  head: () => ({
    meta: [
      { title: "Account | Arcosmos" },
      {
        name: "description",
        content: "Your Arcosmos account and what your API keys have been used for.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { account: result, billing } = Route.useLoaderData();
  const search = Route.useSearch();
  const [deleted, setDeleted] = useState(false);

  if (deleted) {
    return (
      <ContentPage>
        <Message tone="done" title="Your account is deleted">
          <p>You're signed out everywhere, and its keys and connected apps have stopped working.</p>
        </Message>
      </ContentPage>
    );
  }

  return (
    <ContentPage>
      <div className="flex flex-col gap-6">
        {!("error" in result) ? (
          <>
            <AccountView account={result.data}>
              <BillingCard initial={billing} returning={search.billing === "success"} />
            </AccountView>
            <DeleteAccountCard asked={search.delete === true} onDeleted={() => setDeleted(true)} />
          </>
        ) : result.error.code === "sign_in_required" ? (
          <SignedOut />
        ) : (
          <Message tone="error" title="Your account couldn't be loaded">
            <p>{result.error.message}</p>
          </Message>
        )}
      </div>
    </ContentPage>
  );
}

function SignedOut() {
  return (
    <>
      <PageHeading title="Account" />
      <Card className="gap-5">
        <CardTitle text="Your account shows how many requests your API keys have made, by day, route and key.">
          Sign in to see your account
        </CardTitle>
        <div className="flex max-w-sm flex-col gap-4">
          <SignInButtons callbackURL="/account" />
          <AgreeToTerms />
        </div>
      </Card>
    </>
  );
}

function AccountView({ account, children }: { account: Account; children?: React.ReactNode }) {
  const { usage } = account;
  // The email is the session's: the page's data is the account, which doesn't hold it.
  const { data: session } = authClient.useSession();

  return (
    <>
      <PageHeading
        title={account.name}
        action={
          <Button asChild size="lg">
            <Link to="/api-keys">
              Manage keys
              <ArrowRightIcon />
            </Link>
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          {session?.user.email && <>{session.user.email} · </>}
          Since {formatDate(account.created_at)}
        </p>
      </PageHeading>

      <section aria-label="Totals" className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
        <QuotaTile account={account} />
        <StatTile
          label={`Errors, last ${usage.days} days`}
          value={formatCount(usage.by_status.client_error + usage.by_status.server_error)}
          detail={`${formatCount(usage.by_status.client_error)} 4xx · ${formatCount(usage.by_status.server_error)} 5xx`}
        />
        <StatTile
          label="Keys in use"
          value={`${account.keys.active} of ${account.keys.max_active}`}
          detail={`Unrevoked keys the ${account.plan.name} plan allows`}
        />
      </section>

      {children}

      <Card>
        <CardTitle
          text={
            <>
              {formatCount(usage.requests)} in the last {usage.days} days, from every key of the
              account, in UTC
            </>
          }
        >
          Requests per day
        </CardTitle>
        {usage.requests === 0 && <NoRequests />}
        <DailyRequestsChart days={usage.by_day} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ByRoute usage={usage} />
        <ByKey usage={usage} />
      </div>
    </>
  );
}

/**
 * This month's quota: the one figure the page leads with, how much of the plan's monthly
 * requests is used, as a number and a thin bar, and when it resets.
 */
function QuotaTile({ account }: { account: Account }) {
  const { quota, plan } = account;
  const share = Math.min(1, quota.used / quota.limit);
  const full = quota.remaining === 0;

  return (
    <Card className="justify-between gap-3">
      <p className="text-sm text-muted-foreground">
        This month on the <span className="text-foreground">{plan.name}</span> plan
      </p>
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-4xl leading-none font-semibold">{formatCount(quota.used)}</span>
          <span className="text-sm text-muted-foreground">
            of {formatCount(quota.limit)} requests
          </span>
        </p>
        <div
          role="meter"
          aria-label="Monthly quota used"
          aria-valuemin={0}
          aria-valuemax={quota.limit}
          aria-valuenow={Math.min(quota.used, quota.limit)}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={
              full ? "h-full rounded-full bg-destructive" : "h-full rounded-full bg-nebula"
            }
            style={{ width: `${share * 100}%` }}
          />
        </div>
        <p className={full ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {full
            ? `Used up: requests are refused until ${formatDate(quota.resets_at)} (UTC).`
            : `${formatCount(quota.remaining)} left · resets ${formatDate(quota.resets_at)} (UTC)`}
        </p>
      </div>
    </Card>
  );
}

function StatTile({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <Card className="justify-between gap-2">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="flex flex-col gap-0.5">
        <p className="text-2xl leading-none font-semibold">{value}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
    </Card>
  );
}

function NoRequests() {
  return (
    <p className="text-sm text-muted-foreground">
      No requests in this period yet. Send a key with a request and it shows up here within seconds.{" "}
      <Link to="/api-keys" className={LINK}>
        Get a key
      </Link>
    </p>
  );
}

function ByRoute({ usage }: { usage: AccountUsage }) {
  return (
    <Card flush className="self-start">
      <CardTitle className="px-5 pt-5 pb-3">By route</CardTitle>
      {usage.by_route.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">No routes called in this period.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Route</TableHead>
              <TableHead numeric>Requests</TableHead>
              <TableHead numeric>Share</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.by_route.map((r) => (
              <TableRow key={`${r.method} ${r.route}`}>
                <TableCell className="w-full max-w-0 min-w-44">
                  <span className="flex min-w-0 items-center gap-2">
                    <Method method={r.method} />
                    <code className="truncate font-mono text-xs" title={r.route}>
                      {r.route}
                    </code>
                  </span>
                </TableCell>
                <TableCell numeric>{formatCount(r.requests)}</TableCell>
                <TableCell numeric className="text-muted-foreground">
                  {Math.round((r.requests / usage.requests) * 100)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

function ByKey({ usage }: { usage: AccountUsage }) {
  return (
    <Card flush className="self-start">
      <CardTitle className="px-5 pt-5 pb-3">By key</CardTitle>
      {usage.by_key.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          No keys yet.{" "}
          <Link to="/api-keys" className={LINK}>
            Create one
          </Link>
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead numeric>Requests</TableHead>
              <TableHead numeric>Last request</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.by_key.map((k) => (
              <TableRow key={k.id}>
                <TableCell className="w-full max-w-0 min-w-44">
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-1.5 truncate font-semibold">
                      {k.name ?? "Unnamed key"}
                      {k.revoked_at && <Badge variant="outline">Revoked</Badge>}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span>
                  </span>
                </TableCell>
                <TableCell numeric>{formatCount(k.requests)}</TableCell>
                <TableCell numeric className="text-muted-foreground">
                  {k.last_request_at ? formatDateTime(k.last_request_at) : "None"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
