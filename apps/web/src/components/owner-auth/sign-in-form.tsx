"use client";

import { useSignIn } from "@clerk/nextjs";
import Link from "next/link";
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

export const SignInForm = () => {
  const { signIn, errors } = useSignIn();
  const { error, pending, run } = useAuthAction();
  const [codeSent, setCodeSent] = useState(false);
  const [resending, setResending] = useState(false);
  const needsVerification =
    signIn.status === "needs_client_trust" ||
    signIn.status === "needs_second_factor";
  const emailCode =
    needsVerification &&
    signIn.supportedSecondFactors?.some(
      ({ strategy }) => strategy === "email_code",
    );
  const totp =
    needsVerification &&
    !emailCode &&
    signIn.supportedSecondFactors?.some(({ strategy }) => strategy === "totp");
  const backupCode =
    needsVerification &&
    !emailCode &&
    !totp &&
    signIn.supportedSecondFactors?.some(
      ({ strategy }) => strategy === "backup_code",
    );

  const sendCode = async () => {
    checkAuthResult(await signIn.mfa.sendEmailCode());
    setCodeSent(true);
  };

  const finish = async () => {
    if (signIn.status !== "complete") {
      throw new AuthActionError("Verification couldn’t finish. Try again.");
    }
    checkAuthResult(await signIn.finalize({ navigate: openWorkspace }));
  };

  if (needsVerification) {
    return (
      <AuthForm
        title="Verify your sign-in"
        description={
          emailCode
            ? "Use a code sent to your email address."
            : totp
              ? "Enter the code from your authenticator app."
              : backupCode
                ? "Enter one of your saved backup codes."
                : "This account needs another verification method."
        }
        error={error}
      >
        {(totp || backupCode || (emailCode && codeSent)) && (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const code = readAuthField(
                new FormData(event.currentTarget),
                "code",
              ).trim();
              void run(async () => {
                const result = emailCode
                  ? await signIn.mfa.verifyEmailCode({ code })
                  : totp
                    ? await signIn.mfa.verifyTOTP({ code })
                    : await signIn.mfa.verifyBackupCode({ code });
                checkAuthResult(result);
                await finish();
              });
            }}
          >
            {backupCode ? (
              <AuthField name="code" label="Backup code" disabled={pending} />
            ) : (
              <AuthCodeField disabled={pending} />
            )}
            <ActionButton
              type="submit"
              variant="primary"
              className="rounded-xl"
              disabled={pending}
            >
              {pending && !resending ? "Verifying…" : "Verify and sign in"}
            </ActionButton>
          </form>
        )}
        {emailCode && (
          <ActionButton
            type="button"
            className="mt-3 w-full rounded-xl"
            disabled={pending}
            onClick={() =>
              void run(async () => {
                setResending(true);
                try {
                  await sendCode();
                } finally {
                  setResending(false);
                }
              })
            }
          >
            {resending
              ? "Sending…"
              : codeSent
                ? "Send a new code"
                : "Send verification code"}
          </ActionButton>
        )}
        {codeSent && (
          <p className="mt-2 text-sm text-muted" role="status">
            Check your inbox for the latest code.
          </p>
        )}
        <button
          type="button"
          className={authLinkClass}
          disabled={pending}
          onClick={() =>
            void run(async () => {
              await signIn.reset();
              setCodeSent(false);
            })
          }
        >
          Back to sign in
        </button>
      </AuthForm>
    );
  }

  return (
    <AuthForm
      title="Welcome back"
      description="Sign in to your Ogma workspace."
      switchTo="sign-up"
      error={
        error ??
        (errors.global?.some(isSecurityCheckError)
          ? securityCheckMessage
          : errors.global?.[0]?.message)
      }
    >
      <GoogleAuthButton disabled={pending} onStart={run} />
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void run(async () => {
            const identifier = readAuthField(fields, "identifier").trim();
            const password = readAuthField(fields, "password");
            checkAuthResult(
              await signIn.password({ identifier, password }),
              "Couldn’t sign in. Check your email or username and password, then try again.",
            );
            if (
              signIn.status === "needs_client_trust" ||
              signIn.status === "needs_second_factor"
            ) {
              if (
                signIn.supportedSecondFactors?.some(
                  ({ strategy }) => strategy === "email_code",
                )
              )
                await sendCode();
              return;
            }
            await finish();
          });
        }}
      >
        <AuthField
          name="identifier"
          label="Email or username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={pending}
        />
        <AuthField
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          disabled={pending}
          action={
            <Link
              className="text-xs font-semibold text-accent underline-offset-4 hover:underline"
              href="/sign-in/reset"
            >
              Forgot password?
            </Link>
          }
        />
        <ActionButton
          type="submit"
          variant="primary"
          className="rounded-xl"
          disabled={pending}
        >
          {pending ? "Please wait…" : "Sign in"}
        </ActionButton>
      </form>
    </AuthForm>
  );
};
