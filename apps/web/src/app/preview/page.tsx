import type { Metadata } from "next";
import { SampleRoomPreview } from "@/components/SampleRoomPreview";

export const metadata: Metadata = { title: "Nearspace · v2 Sample Room Preview" };

export default function PreviewPage() {
  return <SampleRoomPreview />;
}
