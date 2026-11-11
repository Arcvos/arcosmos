import { createFileRoute } from "@tanstack/react-router";
import { Flythrough } from "#/components/home/Flythrough";
import { Hero } from "#/components/home/Hero";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main>
      <Hero />
      <Flythrough />
    </main>
  );
}
