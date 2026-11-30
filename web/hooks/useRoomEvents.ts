"use client";

import { useEffect, useRef } from "react";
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

interface Options {
  /**
   * Join the room channel. Only confirmed members and the organizer are allowed in it. A person
   * who is still waiting for approval is not, but still receives the decision about THEM on their
   * personal channel, so they pass `joinRoom: false` and just listen.
   */
  joinRoom?: boolean;
}

/**
 * Calls `onChange` (a SWR revalidation) when the server says the room changed, so screens stay
 * current without a reload: the organizer sees a request arrive, the waiting player sees the
 * decision. Bursts are collapsed into one refetch.
 */
export function useRoomEvents(roomId: string, onChange: () => unknown, { joinRoom = true }: Options = {}) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!roomId) return;

    const socket = getSocket();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void callback.current(), 150);
    };
    // The server forgets a socket's rooms when the connection drops: join again on every connect
    const join = () => {
      if (joinRoom) socket.emit("room:join", roomId);
    };

    socket.connect();
    join();
    socket.on("connect", join);
    for (const event of ROOM_EVENTS) socket.on(event, refresh);

    return () => {
      if (timer) clearTimeout(timer);
      socket.off("connect", join);
      for (const event of ROOM_EVENTS) socket.off(event, refresh);
      if (joinRoom) socket.emit("room:leave", roomId);
      // The shared socket is not disconnected here: other screens may be using it.
    };
  }, [roomId, joinRoom]);
}
