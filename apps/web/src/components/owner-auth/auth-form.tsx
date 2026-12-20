"use client";

import { ClerkFailed, ClerkLoading, useAuth, useSignIn } from "@clerk/nextjs";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { FcGoogle } from "react-icons/fc";
import { LuEye, LuEyeOff } from "react-icons/lu";
import { ActionButton } from "@/components/ui/action-button";
import { inputClass } from "@/components/ui/form-fields";
import { InlineAlert } from "@/components/ui/inline-alert";
import { checkAuthResult } from "@/lib/owner-auth/auth-flow";

interface AuthFormProps {
  title: string;
  description: string;
  children: ReactNode;
  error?: string | null;
  switchTo?: "sign-in" | "sign-up";
}

export const authLinkClass =
  "inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline-offset-4 hover:underline active:text-accent-hover";

export const AuthForm = ({
  title,
  description,
  children,
  error,
  switchTo,
}: AuthFormProps) => {
  const { isLoaded, isSignedIn } = useAuth();
  const heading = useRef<HTMLHeadingElement>(null);
  const previousTitle = useRef(title);
  useEffect(() => {
    if (previousTitle.current !== title) heading.current?.focus();
    previousTitle.current = title;
  }, [title]);
  return (
    <section aria-labelledby="auth-heading" className="motion-content">
      <h1
        id="auth-heading"
        ref={heading}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight outline-none sm:text-4xl"
      >
        {title}
      </h1>
      <p className="mt-1 text-sm/5 text-muted">{description}</p>
      <div className="mt-4 [@media(min-height:740px)]:mt-6">
        <ClerkLoading>
          <p role="status" className="text-sm text-muted">
            Loading sign-in…
          </p>
        </ClerkLoading>
        <ClerkFailed>
          <InlineAlert>Sign-in couldn’t load. Reload to try again.</InlineAlert>
        </ClerkFailed>
        {isLoaded &&
          (isSignedIn ? (
            <Link className={authLinkClass} href="/">
              Go to your workspace
            </Link>
          ) : (
            children
          ))}
        {error && <InlineAlert className="mt-4">{error}</InlineAlert>}
      </div>
      {switchTo && !isSignedIn && (
        <p className="mt-1 text-sm text-muted [@media(min-height:740px)]:mt-3">
          {switchTo === "sign-up" ? "New to Ogma?" : "Already have an account?"}{" "}
          <Link href={`/${switchTo}`} className={authLinkClass}>
            {switchTo === "sign-up" ? "Create an account" : "Sign in"}
          </Link>
        </p>
      )}
    </section>
  );
};

interface AuthFieldProps extends ComponentProps<"input"> {
  name: string;
  label: string;
  action?: ReactNode;
}

export const AuthField = ({
  name,
  label,
  action,
  type = "text",
  ...props
}: AuthFieldProps) => {
  const [visible, setVisible] = useState(false);
  const password = type === "password";
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2 text-sm font-medium">
        <label htmlFor={name}>{label}</label>
        {action}
      </div>
      <div className="relative">
        <input
          required
          {...props}
          name={name}
          id={name}
          type={visible && password ? "text" : type}
          className={`${inputClass} min-h-11 rounded-xl ${password ? "pr-12" : ""}`}
        />
        {password && (
          <button
            type="button"
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-xl text-muted hover:text-ink focus-visible:-outline-offset-2 active:text-accent"
            aria-label={visible ? "Hide password" : "Show password"}
            disabled={props.disabled}
            onClick={() => setVisible(!visible)}
          >
            {visible ? (
              <LuEyeOff className="size-4" aria-hidden="true" />
            ) : (
              <LuEye className="size-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
};

interface GoogleAuthButtonProps {
  disabled: boolean;
  onStart: (action: () => Promise<void>) => void;
  retry?: boolean;
  beforeRetry?: () => Promise<unknown>;
}

export const GoogleAuthButton = ({
  disabled,
  onStart,
  retry = false,
  beforeRetry,
}: GoogleAuthButtonProps) => {
  const { signIn } = useSignIn();
  return (
    <>
      <ActionButton
        type="button"
        className="w-full rounded-xl"
        disabled={disabled}
        onClick={() =>
          onStart(async () => {
            if (retry) {
              await beforeRetry?.();
              await signIn.reset();
            }
            const result = await signIn.sso({
              strategy: "oauth_google",
              redirectCallbackUrl: "/sso-callback",
              redirectUrl: "/",
            });
            checkAuthResult(
              result,
              "Google sign-in couldn’t start. Try again.",
            );
          })
        }
      >
        <FcGoogle aria-hidden="true" className="size-5" />
        {retry ? "Try Google again" : "Continue with Google"}
      </ActionButton>
      {!retry && (
        <div className="my-3 flex items-center gap-3 text-xs text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
          or
        </div>
      )}
    </>
  );
};

export const AuthCodeField = ({ disabled }: { disabled: boolean }) => {
  return (
    <AuthField
      name="code"
      label="Verification code"
      autoComplete="one-time-code"
      inputMode="numeric"
      disabled={disabled}
    />
  );
};
