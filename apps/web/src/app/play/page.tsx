import type { Metadata } from "next";
import { PlayClient } from "@/components/PlayClient";

export const metadata: Metadata = { title: "Nearspace · Play (dev)" };

export default function PlayPage() {
  return <PlayClient />;
}
