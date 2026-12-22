"use client";

import { useSettings } from "@/lib/store";
import { useBoard } from "./BoardProvider";

const SAMPLE = ["typescript", "rust", "cli", "devtools"];

/* Your languages and topics. The sample board brings its own until you pick some. */
export function useInterests() {
  const { mode } = useBoard();
  const { interests } = useSettings();
  return mode === "sample" && !interests.length ? SAMPLE : interests;
}
