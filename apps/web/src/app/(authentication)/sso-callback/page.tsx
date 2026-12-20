"use client";

import { HandleSSOCallback, useSignIn, useSignUp } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  isSecurityCheckError,
  openWorkspace,
  securityCheckMessage,
} from "@/lib/owner-auth/auth-flow";
import {
  authLinkClass,
  GoogleAuthButton,
} from "@/components/owner-auth/auth-form";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuthAction } from "@/hooks/use-auth-action";

const SsoCallbackPage = () => {
  const router = useRouter();
  const { errors: signInErrors } = useSignIn();
  const { signUp, errors: signUpErrors } = useSignUp();
  const { error, pending, run } = useAuthAction();
  const [navigationError, setNavigationError] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const providerErrors = [
    ...(signInErrors.global ?? []),
    ...(signUpErrors.global ?? []),
  ];
  const blocked = providerErrors.some(({ code }) => code === "action_blocked");
  const failedSecurityCheck = providerErrors.some(isSecurityCheckError);
  return (
    <section aria-labelledby="callback-heading">
      <h1
        id="callback-heading"
        className="text-4xl font-semibold tracking-tight"
      >
        Connecting to Google
      </h1>
      {(failedSecurityCheck || restarting) && !blocked ? (
        <div className="mt-3 grid gap-3">
          <InlineAlert>{error ?? securityCheckMessage}</InlineAlert>
          <GoogleAuthButton
            retry
            disabled={pending}
            onStart={run}
            beforeRetry={async () => {
              setRestarting(true);
              await signUp.reset();
            }}
          />
        </div>
      ) : blocked || navigationError ? (
        <InlineAlert className="mt-3">
          Google sign-in couldn’t finish. Return to sign-in to try again.
        </InlineAlert>
      ) : (
        <>
          <p className="mt-3 text-sm text-muted" role="status">
            Finishing sign-in…
          </p>
          <HandleSSOCallback
            navigateToApp={(details) => {
              try {
                openWorkspace(details);
              } catch {
                setNavigationError(true);
              }
            }}
            navigateToSignIn={() => router.replace("/sign-in")}
            navigateToSignUp={() => router.replace("/sign-up/continue")}
          />
        </>
      )}
      <Link href="/sign-in" className={authLinkClass}>
        Back to sign in
      </Link>
    </section>
  );
};

export default SsoCallbackPage;
