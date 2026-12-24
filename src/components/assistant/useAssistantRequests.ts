"use client";

/** The latest `openAssistant()` request for the open book. The reader shows its help column on each one
 *  and passes the request on, so one made while the column is closed is not lost. */

import * as React from "react";
import { onOpenAssistant, type OpenAssistantRequest } from "@/lib/assistant/open";
import { useReaderSession } from "@/lib/shell/reader-session";

export function useAssistantRequests(filePath: string, onRequest: () => void): OpenAssistantRequest | null {
  const [request, setRequest] = React.useState<OpenAssistantRequest | null>(null);
  const open = React.useRef(onRequest);
  React.useEffect(() => { open.current = onRequest; });
  // Parked behind another page, the book leaves questions to that page.
  const shown = useReaderSession()?.shown ?? false;
  React.useEffect(() => {
    if (!shown) return;
    return onOpenAssistant((req) => {
      if (req.filePath && req.filePath !== filePath) return;
      setRequest(req);
      open.current();
    });
  }, [filePath, shown]);
  return request;
}
