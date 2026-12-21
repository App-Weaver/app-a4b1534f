import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { isNeonAuthConfigured } from "@/lib/auth/server";

function safeRedirect(value: string | string[] | undefined) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : "/";
}

export default async function AuthPage({ searchParams }: PageProps<"/auth">) {
  const params = await searchParams;
  return (
    <main className="flex min-h-[100dvh] flex-1 flex-col items-center justify-center bg-[#14110F] p-6 text-[#D9CBB8]">
      <Link
        href="/"
        className="mb-6 font-serif text-2xl tracking-[0.06em] text-[#D9CBB8] transition hover:text-[#C88A52]"
      >
        Earthen
      </Link>
      <AuthForm
        configured={isNeonAuthConfigured()}
        initialMode={params.mode === "sign-up" ? "sign-up" : "sign-in"}
        redirectTo={safeRedirect(params.redirect)}
      />
      <Link
        href="/"
        className="mt-6 text-xs tracking-wide text-[#8E7F70] transition hover:text-[#D9CBB8]"
      >
        Return to board
      </Link>
    </main>
  );
}
