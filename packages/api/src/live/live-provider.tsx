import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  connectLiveSocket,
  createLiveClient,
  type LiveClient,
  type LiveHandlers,
  type LiveRoom,
  type LiveRoomState,
  type LiveSocketFactory,
} from './live-client';

const LiveContext = createContext<LiveClient | null>(null);

const NO_ROOM: LiveRoomState = { status: 'joining', joins: 0 };

export function LiveProvider({
  token,
  createSocket = connectLiveSocket,
  children,
}: {
  token: string | null;
  createSocket?: LiveSocketFactory;
  children: ReactNode;
}) {
  const [client] = useState(() => createLiveClient(createSocket));

  useEffect(() => {
    client.setToken(token);
  }, [client, token]);

  useEffect(() => () => client.setToken(null), [client]);

  return <LiveContext.Provider value={client}>{children}</LiveContext.Provider>;
}

export function useLiveRoom(room: LiveRoom | null, handlers: LiveHandlers): LiveRoomState {
  const client = useContext(LiveContext);
  if (!client) throw new Error('useLiveRoom must be used within a LiveProvider');

  const latestHandlers = useRef(handlers);
  useLayoutEffect(() => {
    latestHandlers.current = handlers;
  });

  const subscribe = useCallback(
    (onChange: () => void) =>
      room
        ? client.watch(room, { onChange, handlers: () => latestHandlers.current })
        : () => {},
    [client, room],
  );

  return useSyncExternalStore(subscribe, () => (room ? client.state(room) : NO_ROOM));
}

export function useLiveReconnect(): () => void {
  const client = useContext(LiveContext);
  return useCallback(() => {
    client?.reconnect();
  }, [client]);
}
