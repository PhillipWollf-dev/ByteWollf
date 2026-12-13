"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

/**
 * Edit the display name. Better Auth's `/update-user` endpoint only ever
 * updates the signed-in user, and `databaseHooks` in lib/auth.ts trims and
 * length-checks the name on the server.
 */
export function ProfileForm({ name }: { name: string }) {
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const trimmed = value.trim();
  const unchanged = trimmed === name;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (trimmed.length < 1 || trimmed.length > 100) {
      setError("Enter a name between 1 and 100 characters.");
      return;
    }
    setError(null);
    setPending(true);
    const result = await authClient.updateUser({ name: trimmed });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Could not save your name.");
      return;
    }
    toast.success("Profile updated");
    router.refresh(); // re-render the sidebar with the new name
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <Field data-invalid={Boolean(error)} className="sm:max-w-sm">
        <FieldLabel htmlFor="profile-name">Name</FieldLabel>
        <Input
          id="profile-name"
          name="name"
          autoComplete="name"
          maxLength={100}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={Boolean(error)}
        />
        <FieldError>{error}</FieldError>
      </Field>
      <Button type="submit" variant="outline" disabled={pending || unchanged} className="sm:mt-6">
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Save
      </Button>
    </form>
  );
}
