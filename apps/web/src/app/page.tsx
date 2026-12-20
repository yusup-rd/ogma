import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { validTimeZone } from "@/lib/formatUtil";
import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import { createQueryClient } from "@/lib/queries/query-client";
import { queryKeys } from "@/lib/queries/query-keys";
import { z } from "zod";
import { AuthLayout } from "@/components/owner-auth/auth-layout";
import { SignOutDialog } from "@/components/owner-auth/sign-out-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ResumesDashboard } from "@/components/resumes/resumes-dashboard";
import { fetchOwnerApi } from "@/lib/owner-auth/server-api";
import { resumeListSchema } from "@/lib/resumes/resume-api";

const sessionSchema = z.object({
  signedIn: z.boolean(),
  available: z.boolean(),
});

async function loadSession() {
  const response = await fetchOwnerApi("/api/auth/session");
  if (!response.ok) throw new Error("Session check failed");
  return sessionSchema.parse(await response.json());
}

async function loadResumes() {
  const response = await fetchOwnerApi("/api/resumes");
  if (!response.ok) throw new Error("Resume list unavailable");
  return resumeListSchema.parse(await response.json());
}

async function loadDisplayClock() {
  const timeZone = validTimeZone(
    (await cookies()).get("ogma-time-zone")?.value,
  );
  return timeZone ? { now: Date.now(), timeZone } : null;
}

const HomePage = async () => {
  const demoMode = process.env.NEXT_PUBLIC_OGMA_DEMO_MODE === "true";
  const authenticated = demoMode || Boolean((await auth()).userId);
  if (
    !demoMode &&
    (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
      !process.env.CLERK_SECRET_KEY ||
      !authenticated)
  ) {
    redirect("/sign-in");
  }

  const session = await loadSession().catch(() => null);
  if (!session?.signedIn) {
    return (
      <AuthLayout>
        <h1 className="text-2xl font-semibold tracking-tight">
          Workspace unavailable
        </h1>
        <InlineAlert className="mt-3">
          Couldn’t open your workspace. Reload or sign in again.
        </InlineAlert>
        <div className="mt-4">
          <SignOutDialog />
        </div>
      </AuthLayout>
    );
  }
  const [resumes, initialClock] = await Promise.all([
    loadResumes().catch(() => null),
    loadDisplayClock(),
  ]);
  const queryClient = createQueryClient();
  if (resumes) queryClient.setQueryData(queryKeys.resumeList(false), resumes);
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ResumesDashboard loadFailed={!resumes} initialClock={initialClock} />
    </HydrationBoundary>
  );
};

export default HomePage;
