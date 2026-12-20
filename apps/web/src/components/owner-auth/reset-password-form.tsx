"use client";

import { useSignIn } from "@clerk/nextjs";
import Link from "next/link";
import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { useAuthAction } from "@/hooks/use-auth-action";
import {
  checkAuthResult,
  finishPasswordReset,
  readAuthField,
} from "@/lib/owner-auth/auth-flow";
import { AuthCodeField, AuthField, AuthForm, authLinkClass } from "./auth-form";

export const ResetPasswordForm = () => {
  const { signIn } = useSignIn();
  const { error, pending, run } = useAuthAction();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const needsPassword = email && signIn.status === "needs_new_password";

  return (
    <AuthForm
      title={
        needsPassword
          ? "Choose a new password"
          : email
            ? "Check your email"
            : "Reset your password"
      }
      description={
        needsPassword
          ? "Use your new password the next time you sign in."
          : email
            ? "If an account matches that email, you’ll receive a reset code."
            : "Enter the email address linked to your Ogma account."
      }
      error={error}
    >
      <form
        key={needsPassword ? "password" : email ? "code" : "email"}
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void run(async () => {
            setMessage("");
            if (needsPassword) {
              checkAuthResult(
                await signIn.resetPasswordEmailCode.submitPassword({
                  password: readAuthField(fields, "password"),
                  signOutOfOtherSessions: true,
                }),
              );
              await finishPasswordReset(signIn);
            } else if (email) {
              checkAuthResult(
                await signIn.resetPasswordEmailCode.verifyCode({
                  code: readAuthField(fields, "code").trim(),
                }),
                "That code couldn’t be verified. Check it or request a new one.",
              );
            } else {
              const address = readAuthField(fields, "email").trim();
              const attempt = await signIn.create({ identifier: address });
              if (!attempt.error)
                await signIn.resetPasswordEmailCode.sendCode();
              setEmail(address);
            }
          });
        }}
      >
        {needsPassword ? (
          <AuthField
            name="password"
            label="New password"
            type="password"
            autoComplete="new-password"
            disabled={pending}
          />
        ) : email ? (
          <AuthCodeField disabled={pending} />
        ) : (
          <AuthField
            name="email"
            label="Email address"
            type="email"
            autoComplete="email"
            disabled={pending}
          />
        )}
        <ActionButton
          type="submit"
          variant="primary"
          className="rounded-xl"
          disabled={pending}
        >
          {pending
            ? "Please wait…"
            : needsPassword
              ? "Save password"
              : email
                ? "Verify code"
                : "Send reset code"}
        </ActionButton>
      </form>
      {email && !needsPassword && (
        <div className="mt-2 flex flex-wrap gap-x-4">
          <button
            type="button"
            className={authLinkClass}
            disabled={pending}
            onClick={() =>
              void run(async () => {
                if (signIn.status === "needs_first_factor")
                  await signIn.resetPasswordEmailCode.sendCode();
                setMessage(
                  "If an account matches that email, a new code will be sent.",
                );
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
                await signIn.reset();
                setEmail("");
                setMessage("");
              })
            }
          >
            Change email
          </button>
        </div>
      )}
      {message && (
        <p className="text-sm text-muted" role="status">
          {message}
        </p>
      )}
      <Link className={authLinkClass} href="/sign-in">
        Back to sign in
      </Link>
    </AuthForm>
  );
};
