import type { ClerkProvider } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type ClerkAppearance = NonNullable<
  ComponentProps<typeof ClerkProvider>["appearance"]
>;

export const clerkAppearance: ClerkAppearance = {
  variables: {
    fontFamily: "var(--font-inter), system-ui, sans-serif",
    colorPrimary: "var(--color-accent)",
    colorPrimaryForeground: "var(--color-paper)",
    colorBackground: "var(--color-paper)",
    colorForeground: "var(--color-ink)",
    colorMutedForeground: "var(--color-muted)",
    colorBorder: "var(--color-line)",
    colorRing: "var(--color-accent)",
    borderRadius: "0.75rem",
  },
  options: {
    logoImageUrl: "/icon.svg",
  },
  elements: {
    modalBackdrop: {
      backgroundColor: "color-mix(in srgb, var(--color-ink) 35%, transparent)",
    },
    cardBox: {
      border: "1px solid var(--color-line)",
      borderRadius: "1rem",
      boxShadow: "var(--shadow-xl)",
      maxWidth: "calc(100dvw - 2rem)",
    },
    logoImage: { height: "2rem" },
    headerTitle: {
      fontSize: "1.25rem",
      fontWeight: 600,
      letterSpacing: "-0.025em",
    },
    headerSubtitle: { fontSize: "0.875rem", lineHeight: "1.5" },
    spinner: { color: "var(--color-accent)" },
  },
};
