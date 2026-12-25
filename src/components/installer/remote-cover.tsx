"use client";

/** A cover from a novel site, fetched by the app because the sites refuse other pages' requests. */

import * as React from "react";
import { Cover } from "@/components/shell/cover";

export function RemoteCover({ src, title, className }: { src: string; title: string; className?: string }) {
  const [got, setGot] = React.useState<{ src: string; url: string } | null>(null);
  React.useEffect(() => {
    if (!src) return;
    let live = true;
    window.electronAPI?.installerProxyImage(src).then((url) => { if (live) setGot({ src, url }); }, () => undefined);
    return () => { live = false; };
  }, [src]);
  return <Cover src={got?.src === src ? got.url : ""} title={title} className={className} />;
}
