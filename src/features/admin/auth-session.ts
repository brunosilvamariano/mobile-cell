type SessionObserver = {
  invalidate: (userId: string | null) => void;
  load: () => void | Promise<void>;
  schedule?: (task: () => void) => void;
};

/** Clear the previous identity synchronously; never call Auth again inside its callback. */
export function observeAdminSession({ invalidate, load, schedule = queueMicrotask }: SessionObserver) {
  let active = true, initialized = false, userId: string | null = null, revision = 0;
  return {
    update(nextUserId: string | null) {
      if (!active || (initialized && nextUserId === userId)) return;
      initialized = true; userId = nextUserId;
      const request = ++revision;
      invalidate(nextUserId);
      if (nextUserId) schedule(() => { if (active && request === revision) void load(); });
    },
    dispose() { active = false; revision++; },
  };
}
