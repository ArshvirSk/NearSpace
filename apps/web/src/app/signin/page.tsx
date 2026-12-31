import type { Metadata } from "next";
import { SignInClient } from "@/components/SignInClient";

export const metadata: Metadata = { title: "Nearspace · Owner sign in" };

export default function SignInPage() {
  return <SignInClient />;
}
