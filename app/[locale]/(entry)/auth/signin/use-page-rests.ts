"use client";

import { useEffect, useState } from "react";

import { whenPageRests } from "@/core/utils/when-page-rests";

export function usePageRests() {
  const [rests, setRests] = useState(false);

  useEffect(() => whenPageRests(() => setRests(true)), []);

  return rests;
}
