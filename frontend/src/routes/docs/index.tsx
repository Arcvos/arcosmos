import { createFileRoute, redirect } from "@tanstack/react-router";

// The docs are the API reference so far, so /docs goes there, permanently.
export const Route = createFileRoute("/docs/")({
  beforeLoad: () => {
    throw redirect({ to: "/docs/api", statusCode: 301 });
  },
});
