import { useEffect, useState } from "react";
import { ServerInfo, serverInfo } from "../net/server";

/** The motli server, once it's known whether there is one (undefined if there isn't) */
export function useServer(): ServerInfo | undefined {
  const [server, setServer] = useState<ServerInfo>();
  useEffect(() => {
    let live = true;
    void serverInfo().then((s) => live && setServer(s));
    return () => {
      live = false;
    };
  }, []);
  return server;
}
