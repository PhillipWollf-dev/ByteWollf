import { redirect } from "next/navigation";

/** "/" has no content of its own; signed-out users are caught by proxy.ts. */
export default function Home() {
  redirect("/dashboard");
}
