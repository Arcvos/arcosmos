import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon } from "lucide-react";
import type { Account, AccountUsage } from "api/rpc";
import { DailyRequestsChart } from "#/components/account/DailyRequestsChart";
import { formatCount, formatDate, formatDateTime } from "#/components/account/format";
import { SignInButtons } from "#/components/auth/SignInButtons";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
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

export const Route = createFileRoute("/account")({
  loader: () => getAccount(),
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
  const result = Route.useLoaderData();

  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex max-w-4xl flex-col gap-6 pt-[clamp(2.5rem,8svh,5rem)]">
        {!("error" in result) ? (
          <AccountView account={result.data} />
        ) : result.error.code === "sign_in_required" ? (
          <SignedOut />
        ) : (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Your account couldn't be loaded</AlertTitle>
            <AlertDescription>{result.error.message}</AlertDescription>
          </Alert>
        )}
      </div>
    </main>
  );
}

function SignedOut() {
  return (
    <>
      <h1 className="font-display text-[clamp(1.75rem,4vw,2.75rem)] leading-none font-black font-stretch-125% uppercase">
        Account
      </h1>
      <Card className="gap-5 px-5 py-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">Sign in to see your account</h2>
          <p className="text-sm text-muted-foreground">
            Your account shows how many requests your API keys have made, by day, route and key.
          </p>
        </div>
        <div className="max-w-sm">
          <SignInButtons callbackURL="/account" />
        </div>
      </Card>
    </>
  );
}

function AccountView({ account }: { account: Account }) {
  const { usage } = account;
  // The email is the session's: the page's data is the account, which doesn't hold it.
  const { data: session } = authClient.useSession();

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="truncate font-display text-[clamp(1.75rem,4vw,2.75rem)] leading-none font-black font-stretch-125% uppercase">
            {account.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {session?.user.email && <>{session.user.email} · </>}
            Since {formatDate(account.created_at)}
          </p>
        </div>
        <Button asChild variant="outline" size="lg">
          <Link to="/api-keys">
            Manage keys
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
      </header>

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

      <Card className="gap-4 px-5 py-5">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-base font-medium">Requests per day</h2>
          <p className="text-xs text-muted-foreground">
            {formatCount(usage.requests)} in the last {usage.days} days, from every key of the
            account, in UTC
          </p>
        </div>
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
    <Card className="justify-between gap-3 px-5 py-4">
      <p className="text-sm text-muted-foreground">
        This month on the <span className="text-foreground">{plan.name}</span> plan
      </p>
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-5xl leading-none font-semibold text-foreground">
            {formatCount(quota.used)}
          </span>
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
    <Card className="justify-between gap-2 px-5 py-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="flex flex-col gap-0.5">
        <p className="text-2xl leading-none font-semibold text-foreground">{value}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
    </Card>
  );
}

function NoRequests() {
  return (
    <p className="text-sm text-muted-foreground">
      No requests in this period yet. Send a key with a request and it shows up here within seconds.{" "}
      <Link to="/api-keys" className="text-nebula-soft underline-offset-4 hover:underline">
        Get a key
      </Link>
    </p>
  );
}

function ByRoute({ usage }: { usage: AccountUsage }) {
  return (
    <Card className="gap-3 px-5 py-5">
      <h2 className="text-base font-medium">By route</h2>
      {usage.by_route.length === 0 ? (
        <p className="text-sm text-muted-foreground">No routes called in this period.</p>
      ) : (
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-2">Route</TableHead>
              <TableHead className="px-2 text-right">Requests</TableHead>
              <TableHead className="px-2 text-right">Share</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.by_route.map((r) => (
              <TableRow key={`${r.method} ${r.route}`}>
                <TableCell className="max-w-0 px-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge
                      variant="outline"
                      className="h-4.5 shrink-0 px-1.5 font-mono text-[10px]"
                    >
                      {r.method}
                    </Badge>
                    <code className="truncate font-mono text-foreground/90" title={r.route}>
                      {r.route}
                    </code>
                  </span>
                </TableCell>
                <TableCell className="px-2 text-right tabular-nums">
                  {formatCount(r.requests)}
                </TableCell>
                <TableCell className="px-2 text-right text-muted-foreground tabular-nums">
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
    <Card className="gap-3 px-5 py-5">
      <h2 className="text-base font-medium">By key</h2>
      {usage.by_key.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No keys yet.{" "}
          <Link to="/api-keys" className="text-nebula-soft underline-offset-4 hover:underline">
            Create one
          </Link>
        </p>
      ) : (
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-2">Key</TableHead>
              <TableHead className="px-2 text-right">Requests</TableHead>
              <TableHead className="px-2 text-right">Last request</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.by_key.map((k) => (
              <TableRow key={k.id}>
                <TableCell className="max-w-0 px-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-1.5 truncate font-medium text-foreground">
                      {k.name ?? "Unnamed key"}
                      {k.revoked_at && (
                        <Badge variant="outline" className="h-4 px-1 text-[10px]">
                          Revoked
                        </Badge>
                      )}
                    </span>
                    <span className="font-mono text-muted-foreground">{k.prefix}…</span>
                  </span>
                </TableCell>
                <TableCell className="px-2 text-right tabular-nums">
                  {formatCount(k.requests)}
                </TableCell>
                <TableCell className="px-2 text-right whitespace-nowrap text-muted-foreground">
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
