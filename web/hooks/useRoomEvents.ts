"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { mutate as globalMutate } from "swr";
import { keys } from "../lib/keys";
import { getSocket } from "../lib/socket";

// Everything that changes what a room screen shows
const ROOM_EVENTS = [
  "member:requested", // somebody asked to join
  "member:updated", // approved / rejected / promoted / marked absent / removed
  "member:substituted",
  "waitlist:updated",
  "room:updated", // locked / unlocked / edited / canceled
  "room:started",
  "room:redrawn",
];

// A safety net next to the real-time events: the screen refetches this often while it is visible
const POLL_MS = 10_000;
const STATUS_TOAST_ID = "realtime-status";

interface Options {
  /**
   * Join the room channel. Only confirmed members and the organizer are allowed in it. A person
   * who is still waiting for approval is not, but still receives the decision about THEM on their
   * personal channel, so they pass `joinRoom: false` and just listen.
   */
  joinRoom?: boolean;
  /** Called for every room event, e.g. to tell the organizer "new request" */
  onEvent?: (event: string, payload: unknown) => void;
}

/**
 * Keeps a room screen current without a reload.
 *
 *  1. Real time: when the server announces a change, `onChange` (a SWR revalidation) runs. Bursts
 *     collapse into one refetch.
 *  2. Safety net: the same refetch also runs every 10 s while the tab is visible, when the tab
 *     regains focus and when the network comes back. Sockets can be blocked by a network, a proxy
 *     or an old tab opened before an update; without this the organizer would look at a stale panel
 *     and see "no requests" while people are waiting.
 *  3. The person is told when real time is down (once), and when it is back, instead of the screen
 *     silently going stale.
 */
export function useRoomEvents(
  roomId: string,
  onChange: () => unknown,
  { joinRoom = true, onEvent }: Options = {},
) {
  const router = useRouter();
  const callback = useRef(onChange);
  const eventCallback = useRef(onEvent);
  useEffect(() => {
    callback.current = onChange;
    eventCallback.current = onEvent;
  }, [onChange, onEvent]);

  useEffect(() => {
    if (!roomId) return;

    const socket = getSocket();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let down = false; // real time is currently unavailable (and the person was told)

    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void callback.current(), 150);
    };
    const refreshNow = () => void callback.current();

    // The server forgets a socket's rooms when the connection drops: join again on every connect
    const join = () => {
      if (joinRoom) socket.emit("room:join", roomId);
    };
    const handleConnect = () => {
      join();
      if (down) {
        down = false;
        toast.success("Conexão em tempo real restabelecida.", { id: STATUS_TOAST_ID, duration: 3000 });
        refreshNow(); // whatever happened while it was down
      }
    };
    const handleDown = (reason?: unknown) => {
      // "io client disconnect" = this app closed it on purpose (leaving the screen)
      if (reason === "io client disconnect" || down) return;
      down = true;
      toast.warning(
        "Sem conexão em tempo real. A tela continua se atualizando sozinha a cada poucos segundos.",
        { id: STATUS_TOAST_ID, duration: 8000 },
      );
    };
    const handleRoomEvent = (event: string) => (payload: unknown) => {
      eventCallback.current?.(event, payload);
      refresh();
    };
    // The organizer cancelled the room: it no longer exists (cancelling deletes it). Say so and leave the
    // screen instead of letting it refetch a room that is gone.
    const handleCanceled = (payload: unknown) => {
      const title = (payload as { title?: string } | null)?.title;
      toast.info(title ? `A sala "${title}" foi cancelada pelo organizador.` : "A sala foi cancelada pelo organizador.", { id: "room-canceled", duration: 6000 });
      void globalMutate(keys.rooms);
      router.replace("/inicio");
    };
    const listeners = ROOM_EVENTS.map((event) => [event, handleRoomEvent(event)] as const);

    socket.connect();
    join();
    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDown);
    socket.on("connect_error", handleDown);
    for (const [event, listener] of listeners) socket.on(event, listener);
    socket.on("room:canceled", handleCanceled);

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") refreshNow();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshNow();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refreshNow);

    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refreshNow);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDown);
      socket.off("connect_error", handleDown);
      for (const [event, listener] of listeners) socket.off(event, listener);
      socket.off("room:canceled", handleCanceled);
      if (joinRoom) socket.emit("room:leave", roomId);
      toast.dismiss(STATUS_TOAST_ID);
      // The shared socket is not disconnected here: other screens may be using it.
    };
  }, [roomId, joinRoom, router]);
}
