import type { useSignIn } from "@clerk/nextjs";
export class AuthActionError extends Error {}

export const securityCheckMessage =
  "The security check couldn’t finish. Try again in your browser.";

export const isSecurityCheckError = ({ code }: { code?: string }) =>
  code?.startsWith("protect_check_") ?? false;

export const readAuthField = (fields: FormData, name: string) => {
  const value = fields.get(name);
  return typeof value === "string" ? value : "";
};

export const checkAuthResult = (
  result: {
    error: {
      code?: string;
      message: string;
      longMessage?: string;
      errors?: { code?: string }[];
    } | null;
  },
  fallback?: string,
) => {
  if (result.error) {
    throw new AuthActionError(
      isSecurityCheckError(result.error) ||
        result.error.errors?.some(isSecurityCheckError)
        ? securityCheckMessage
        : (fallback ?? result.error.longMessage ?? result.error.message),
    );
  }
};

type SignIn = ReturnType<typeof useSignIn>["signIn"];
type Navigate = NonNullable<Parameters<SignIn["finalize"]>[0]>["navigate"];

export const openWorkspace: NonNullable<Navigate> = ({
  session,
  decorateUrl,
}) => {
  if (session?.currentTask) {
    throw new AuthActionError(
      "Your account needs another verification step before you can sign in.",
    );
  }
  window.location.replace(decorateUrl("/"));
};

export async function finishPasswordReset(signIn: SignIn) {
  if (
    signIn.status === "needs_client_trust" ||
    signIn.status === "needs_second_factor"
  ) {
    window.location.replace("/sign-in");
  } else if (signIn.status === "complete") {
    checkAuthResult(await signIn.finalize({ navigate: openWorkspace }));
  } else {
    throw new AuthActionError(
      "Password reset couldn’t finish. Sign in again to continue.",
    );
  }
}
