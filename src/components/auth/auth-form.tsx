"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Sparkles } from "lucide-react";
import { z } from "zod";
import { demoSignInAction } from "@/app/(auth)/sign-in/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { signIn } from "@/lib/auth-client";

// Client-side validation gives instant feedback. Better Auth validates
// again on the server, which is what actually protects us.
const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type FieldErrors = Partial<Record<"email" | "password", string>>;

/** Only allow redirects to our own pages (prevents open-redirect attacks). */
function safeNextPath(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

/**
 * Sign-in for the owner, plus "Explore with sample data" for everyone else
 * (D25). There is no sign-up: ByteWollf is a personal app.
 */
export function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const [demoPending, startDemo] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const busy = pending || demoPending;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = signInSchema.safeParse(values);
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

    const { error } = await signIn.email(parsed.data);

    if (error) {
      setPending(false);
      // Keep sign-in errors generic so we don't reveal which emails exist. A server
      // failure says nothing about the account, so it gets its own message.
      setFormError(
        error.status === 429
          ? "Too many attempts. Please wait a minute and try again."
          : (error.status ?? 0) >= 500
            ? "The server had a problem, so we couldn't check your details. Try again shortly."
            : "Incorrect email or password.",
      );
      return;
    }

    router.replace(safeNextPath(searchParams.get("next")));
    router.refresh();
  }

  function onDemo() {
    setFormError(null);
    startDemo(async () => {
      // On success the action redirects to the dashboard and never returns.
      const result = await demoSignInAction();
      if (result && !result.ok) setFormError(result.error);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Welcome back</CardTitle>
        <CardDescription>Sign in to see your financial overview.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            {searchParams.get("deleted") === "1" && (
              <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
                Your account and all of its data have been deleted.
              </p>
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
                autoComplete="current-password"
                aria-invalid={Boolean(fieldErrors.password)}
                required
              />
              <FieldError>{fieldErrors.password}</FieldError>
            </Field>

            {formError && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {formError}
              </p>
            )}

            <Button type="submit" size="lg" disabled={busy} className="w-full">
              {pending && <LoaderCircle className="animate-spin" aria-hidden />}
              Sign in
            </Button>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <Separator className="flex-1" />
              or
              <Separator className="flex-1" />
            </div>

            <div className="flex flex-col gap-2">
              <Button type="button" variant="outline" size="lg" disabled={busy} onClick={onDemo} className="w-full">
                {demoPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
                Explore with sample data
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                A read-only demo. No sign-up, no real bank data.
              </p>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
