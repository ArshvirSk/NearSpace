import type { Metadata } from "next";
import { OfficeClient } from "@/components/OfficeClient";

export const metadata: Metadata = {
  title: "Nearspace · Join Office",
};

export default async function InvitePage({ params }: { params: Promise<{ inviteCode: string }> }) {
  const { inviteCode } = await params;
  return <OfficeClient inviteCode={inviteCode} />;
}
