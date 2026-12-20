"use client";

import { useSignUp } from "@clerk/nextjs";
import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { useAuthAction } from "@/hooks/use-auth-action";
import {
  AuthActionError,
  checkAuthResult,
  isSecurityCheckError,
  openWorkspace,
  readAuthField,
  securityCheckMessage,
} from "@/lib/owner-auth/auth-flow";
import {
  AuthCodeField,
  AuthField,
  AuthForm,
  GoogleAuthButton,
  authLinkClass,
} from "./auth-form";

interface SignUpFormProps {
  completingGoogle?: boolean;
}

export const SignUpForm = ({ completingGoogle = false }: SignUpFormProps) => {
  const { signUp, errors } = useSignUp();
  const { error, pending, run } = useAuthAction();
  const [verifying, setVerifying] = useState(false);
  const [status, setStatus] = useState("");
  const missingEmail = signUp.missingFields?.includes("email_address");
  const missingUsername = signUp.missingFields?.includes("username");
  const canVerifyEmail = signUp.unverifiedFields?.includes("email_address");
  const needsSecurityCheck = signUp.missingFields?.includes("protect_check");
  const failedSecurityCheck = errors.global?.some(isSecurityCheckError);

  const finish = async () => {
    if (signUp.status === "complete") {
      checkAuthResult(await signUp.finalize({ navigate: openWorkspace }));
    } else if (signUp.missingFields?.includes("username")) {
      throw new AuthActionError(
        "Choose a username to finish creating your account.",
      );
    } else if (signUp.missingFields?.includes("protect_check")) {
      throw new AuthActionError(securityCheckMessage);
    } else if (signUp.unverifiedFields?.includes("email_address")) {
      setVerifying(true);
      checkAuthResult(await signUp.verifications.sendEmailCode());
      setStatus("Check your inbox for the latest code.");
    } else {
      throw new AuthActionError(
        "Your account needs more information. Start again from the sign-up page.",
      );
    }
  };

  const retryGoogle =
    completingGoogle &&
    (!signUp.id ||
      needsSecurityCheck ||
      failedSecurityCheck ||
      (signUp.status !== "missing_requirements" &&
        signUp.status !== "complete"));
  return (
    <AuthForm
      title={
        retryGoogle
          ? "Try Google sign-in again"
          : verifying
            ? "Verify your email"
            : completingGoogle
              ? "Finish creating your account"
              : "Create your account"
      }
      description={
        retryGoogle
          ? needsSecurityCheck || failedSecurityCheck
            ? securityCheckMessage
            : "Start a new Google sign-in to continue."
          : verifying
            ? "Enter the one-time code we sent to your email address."
            : completingGoogle
              ? "Complete sign-up to open your Ogma workspace."
              : "Save resumes and track applications."
      }
      switchTo={verifying ? undefined : "sign-in"}
      error={
        error ??
        (retryGoogle
          ? undefined
          : failedSecurityCheck
            ? securityCheckMessage
            : errors.global?.[0]?.message)
      }
    >
      {retryGoogle ? (
        <GoogleAuthButton
          retry
          disabled={pending}
          onStart={run}
          beforeRetry={() => signUp.reset()}
        />
      ) : (
        <>
          {!verifying && !completingGoogle && (
            <GoogleAuthButton disabled={pending} onStart={run} />
          )}
          <form
            key={verifying ? "verify" : "create"}
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void run(async () => {
                setStatus("");
                const emailAddress = readAuthField(fields, "email").trim();
                const username = readAuthField(fields, "username").trim();
                if (verifying) {
                  checkAuthResult(
                    await signUp.verifications.verifyEmailCode({
                      code: readAuthField(fields, "code").trim(),
                    }),
                  );
                  if (signUp.status !== "complete")
                    throw new AuthActionError(
                      "Verification couldn’t finish. Try again.",
                    );
                } else if (
                  completingGoogle &&
                  (missingUsername || missingEmail)
                ) {
                  checkAuthResult(
                    await signUp.update({
                      ...(missingEmail ? { emailAddress } : {}),
                      ...(missingUsername ? { username } : {}),
                    }),
                  );
                } else if (!completingGoogle) {
                  checkAuthResult(
                    await signUp.password({
                      emailAddress,
                      password: readAuthField(fields, "password"),
                      ...(username ? { username } : {}),
                    }),
                  );
                }
                await finish();
              });
            }}
          >
            {verifying ? (
              <AuthCodeField disabled={pending} />
            ) : (
              <>
                {(!completingGoogle || missingEmail) && (
                  <AuthField
                    name="email"
                    label="Email address"
                    type="email"
                    autoComplete="email"
                    disabled={pending}
                  />
                )}
                {(!completingGoogle || missingUsername) && (
                  <AuthField
                    name="username"
                    label={missingUsername ? "Username" : "Username (optional)"}
                    required={missingUsername ?? false}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={pending}
                  />
                )}
                {!completingGoogle && (
                  <AuthField
                    name="password"
                    label="Password"
                    type="password"
                    autoComplete="new-password"
                    disabled={pending}
                  />
                )}
              </>
            )}
            <div
              id="clerk-captcha"
              data-cl-size="flexible"
              className="empty:hidden"
            />
            <ActionButton
              type="submit"
              variant="primary"
              className="rounded-xl"
              disabled={pending}
            >
              {pending
                ? "Please wait…"
                : verifying
                  ? "Verify email"
                  : completingGoogle && canVerifyEmail
                    ? "Send verification code"
                    : "Create account"}
            </ActionButton>
          </form>
          {verifying && (
            <div className="mt-2 flex flex-wrap gap-x-4">
              <button
                type="button"
                className={authLinkClass}
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    checkAuthResult(await signUp.verifications.sendEmailCode());
                    setStatus("Check your inbox for the latest code.");
                  })
                }
              >
                Resend code
              </button>
              <button
                type="button"
                className={authLinkClass}
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    await signUp.reset();
                    setVerifying(false);
                    setStatus("");
                    if (completingGoogle) window.location.replace("/sign-up");
                  })
                }
              >
                Start over
              </button>
            </div>
          )}
          {status && (
            <p className="text-sm text-muted" role="status">
              {status}
            </p>
          )}
        </>
      )}
    </AuthForm>
  );
};
