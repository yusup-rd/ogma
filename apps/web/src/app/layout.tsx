import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
import { AppToaster } from "@/components/ui/app-toaster";
import { InteractionModality } from "@/providers/interaction-modality";
import { clerkAppearance } from "@/lib/owner-auth/clerk-appearance";

const inter = localFont({
  src: "./fonts/inter-variable.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

interface RootLayoutProps {
  children: ReactNode;
}

export const metadata: Metadata = {
  title: "Ogma",
  description: "A private resume builder.",
};

const RootLayout = ({ children }: RootLayoutProps) => {
  const app = (
    <QueryProvider>
      <InteractionModality />
      {children}
      <AppToaster />
    </QueryProvider>
  );
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-canvas font-sans text-ink antialiased">
        {process.env.NEXT_PUBLIC_OGMA_DEMO_MODE !== "true" &&
        process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? (
          <ClerkProvider
            signInUrl="/sign-in"
            signUpUrl="/sign-up"
            appearance={clerkAppearance}
          >
            {app}
          </ClerkProvider>
        ) : (
          app
        )}
      </body>
    </html>
  );
};

export default RootLayout;
