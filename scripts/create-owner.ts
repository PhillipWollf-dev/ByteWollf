/**
 * Creates the owner's account (D25). Public sign-up is off, so this is the
 * only way to make a real account, e.g. on a fresh Neon database.
 *
 * Run:  npm run create-owner -- you@example.com "Your Name"
 *
 * You're asked for the password (at least 12 characters); it isn't shown
 * while you type and is never stored anywhere but as a scrypt hash.
 */
import "dotenv/config";
import { createInterface } from "node:readline";

/** One prompt reader for every question; typed text is hidden. */
function hiddenPrompter() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  const lines: string[] = [];
  const waiting: ((line: string) => void)[] = [];
  rl.on("line", (line) => (waiting.length ? waiting.shift()!(line) : lines.push(line)));
  rl.on("close", () => waiting.splice(0).forEach((resolve) => resolve("")));
  const output = rl as unknown as { _writeToOutput: (s: string) => void };
  const write = output._writeToOutput.bind(rl);
  let muted = false;
  output._writeToOutput = (s: string) => (muted ? undefined : write(s));
  return {
    ask(question: string): Promise<string> {
      muted = false;
      process.stdout.write(question);
      muted = true;
      return new Promise((resolve) => {
        const done = (line: string) => {
          process.stdout.write("\n");
          resolve(line);
        };
        if (lines.length) done(lines.shift()!);
        else waiting.push(done);
      });
    },
    close: () => rl.close(),
  };
}

async function main() {
  const [email, ...nameParts] = process.argv.slice(2);
  const name = nameParts.join(" ").trim();
  if (!email || !email.includes("@") || !name) {
    throw new Error('Usage: npm run create-owner -- you@example.com "Your Name"');
  }

  const { DEMO_EMAIL } = await import("@/lib/demo-user");
  if (email.trim().toLowerCase() === DEMO_EMAIL) throw new Error(`${DEMO_EMAIL} is reserved for the demo account.`);

  const prompt = hiddenPrompter();
  const password = await prompt.ask("Password (12–128 characters): ");
  const repeated = await prompt.ask("Repeat the password: ");
  prompt.close();
  if (password.length < 12 || password.length > 128) throw new Error("The password must be 12–128 characters.");
  if (password !== repeated) throw new Error("The passwords don't match.");

  const { createCredentialUser } = await import("@/lib/user-accounts");
  const user = await createCredentialUser({ email, name, password });
  console.log(`Created ${user.email}. Sign in at /sign-in.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { prisma } = await import("@/lib/db");
    await prisma.$disconnect();
  });
