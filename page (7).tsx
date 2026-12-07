import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser, logIn } from "@/lib/auth";

const LoginForm = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

async function loginAction(formData: FormData) {
  "use server";
  const parsed = LoginForm.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) redirect("/login?error=1");
  const result = await logIn(parsed.data.email, parsed.data.password);
  if (!result.ok) redirect("/login?error=1");
  redirect("/dashboard");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; welcome?: string }>;
}) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { error, welcome } = await searchParams;

  return (
    <main>
      <div className="card login">
        <h1>Sign in</h1>
        <p className="muted">Franchise insurance compliance</p>
        {welcome && <p className="ok">Your account is ready. Sign in with your new password.</p>}
        {error && <p className="error">Email or password is incorrect.</p>}
        <form action={loginAction}>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <button type="submit">Sign in</button>
        </form>
      </div>
    </main>
  );
}
