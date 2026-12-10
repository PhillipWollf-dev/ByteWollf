import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  // Suspense is required because the form reads `?next=` from the URL.
  return (
    <Suspense>
      <AuthForm mode="sign-in" />
    </Suspense>
  );
}
