import { redirect } from "next/navigation";

/**
 * Public sign-up is off (D25): ByteWollf is a personal app. Old links to
 * /sign-up land on the sign-in page, which offers the read-only demo.
 */
export default function SignUpPage() {
  redirect("/sign-in");
}
