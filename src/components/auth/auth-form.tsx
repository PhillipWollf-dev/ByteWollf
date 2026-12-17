"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { signIn, signUp } from "@/lib/auth-client";

type Mode = "sign-in" | "sign-up";

// Client-side validation gives instant feedback. Better Auth validates
// again on the server, which is what actually protects us.
const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

const signUpSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(12, "Use at least 12 characters")
    .max(128, "Use at most 128 characters"),
});

type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;

/** Only allow redirects to our own pages (prevents open-redirect attacks). */
function safeNextPath(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const isSignUp = mode === "sign-up";

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = (isSignUp ? signUpSchema : signInSchema).safeParse(values);
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        errors[key] ??= issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setPending(true);

    const { error } = isSignUp
      ? await signUp.email(parsed.data as z.infer<typeof signUpSchema>)
      : await signIn.email(parsed.data);

    if (error) {
      setPending(false);
      // Keep sign-in errors generic so we don't reveal which emails exist. A server
      // failure says nothing about the account, so it gets its own message.
      setFormError(
        error.status === 429
          ? "Too many attempts. Please wait a minute and try again."
          : error.status >= 500
            ? "The server had a problem, so we couldn’t check your details. Please try again shortly."
            : isSignUp
              ? (error.message ?? "Could not create your account.")
              : "Incorrect email or password.",
      );
      return;
    }

    router.replace(safeNextPath(searchParams.get("next")));
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{isSignUp ? "Create your account" : "Welcome back"}</CardTitle>
        <CardDescription>
          {isSignUp
            ? "Start tracking your balances, spending and bills."
            : "Sign in to see your financial overview."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {!isSignUp && searchParams.get("deleted") === "1" && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                Your account and all of its data have been deleted.
              </p>
            )}
            {isSignUp && (
              <Field data-invalid={Boolean(fieldErrors.name)}>
                <FieldLabel htmlFor="name">Name</FieldLabel>
                <Input
                  id="name"
                  name="name"
                  autoComplete="name"
                  aria-invalid={Boolean(fieldErrors.name)}
                  required
                />
                <FieldError>{fieldErrors.name}</FieldError>
              </Field>
            )}
            <Field data-invalid={Boolean(fieldErrors.email)}>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                aria-invalid={Boolean(fieldErrors.email)}
                required
              />
              <FieldError>{fieldErrors.email}</FieldError>
            </Field>
            <Field data-invalid={Boolean(fieldErrors.password)}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                aria-invalid={Boolean(fieldErrors.password)}
                required
              />
              <FieldError>{fieldErrors.password}</FieldError>
              {isSignUp && !fieldErrors.password && (
                <p className="text-xs text-muted-foreground">At least 12 characters.</p>
              )}
            </Field>

            {formError && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {formError}
              </p>
            )}

            <Button type="submit" size="lg" disabled={pending} className="w-full">
              {pending && <LoaderCircle className="animate-spin" aria-hidden />}
              {isSignUp ? "Create account" : "Sign in"}
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              {isSignUp ? "Already have an account? " : "New here? "}
              <Link
                href={isSignUp ? "/sign-in" : "/sign-up"}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {isSignUp ? "Sign in" : "Create an account"}
              </Link>
            </p>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
