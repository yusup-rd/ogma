import type { ReactNode } from "react";
import { AuthLayout } from "@/components/owner-auth/auth-layout";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ClearSessionQueries } from "@/providers/query-provider";
import { redirect } from "next/navigation";

interface AuthenticationLayoutProps {
  children: ReactNode;
}

const AuthenticationLayout = ({ children }: AuthenticationLayoutProps) => {
  if (process.env.NEXT_PUBLIC_OGMA_DEMO_MODE === "true") redirect("/");
  const configured =
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.CLERK_SECRET_KEY;
  return (
    <AuthLayout>
      <ClearSessionQueries />
      {configured ? (
        children
      ) : (
        <InlineAlert>
          Sign-in is currently unavailable. Try again later.
        </InlineAlert>
      )}
    </AuthLayout>
  );
};

export default AuthenticationLayout;
