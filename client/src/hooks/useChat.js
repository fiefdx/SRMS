import { useCallback, useEffect, useRef, useState } from 'react';

let counter = 0;
const nextId = () => `msg-${Date.now()}-${counter++}`;

/**
 * Chat state machine: user message → "typing…" placeholder → assistant reply.
 *
 * `resolve(question, context)` may be async — it is the call to POST /api/ai/ask — and the typing
 * placeholder stays up until it settles. There is no artificial 650 ms delay any more: that existed to
 * make a local, instant answer feel like it was doing something. A real round trip needs no theatre, and
 * a spinner that lies about latency is worse than none.
 *
 * A rejected `resolve` becomes an assistant message carrying the server's own sentence, so a failed
 * question still shows up in the transcript instead of silently doing nothing.
 *
 * `intro` may be a string or a { text, options } object; options are rendered inside the transcript
 * as clickable questions.
 */
export default function useChat({ intro, resolve }) {
  // Frozen on first render so the reset handler stays stable. `intro` may be a string or an object.
  const [introMessage] = useState(() => (typeof intro === 'string' ? { text: intro } : intro));
  const buildIntro = useCallback(
    () => ({ id: nextId(), role: 'assistant', ...introMessage }),
    [introMessage],
  );

  const [messages, setMessages] = useState(() => [buildIntro()]);
  const [pending, setPending] = useState(false);
  const timers = useRef([]);

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const send = useCallback(
    async (question, context) => {
      const trimmed = question.trim();
      if (!trimmed || pending) return;

      setMessages((prev) => [
        ...prev,
        { id: nextId(), role: 'user', text: trimmed },
        { id: 'typing', role: 'typing', text: 'Checking the menu and your history…' },
      ]);
      setPending(true);

      try {
        const answer = await resolve(trimmed, context);
        setMessages((prev) => [
          ...prev.filter((message) => message.role !== 'typing'),
          { id: nextId(), role: 'assistant', ...answer },
        ]);
      } catch (failure) {
        setMessages((prev) => [
          ...prev.filter((message) => message.role !== 'typing'),
          {
            id: nextId(),
            role: 'assistant',
            text: failure.offline
              ? 'The assistant cannot reach the server right now, so it cannot answer reliably. Start the API (npm run dev in server/) and ask again.'
              : failure.message || 'The assistant could not answer that.',
            failed: true,
          },
        ]);
      } finally {
        setPending(false);
      }
    },
    [pending, resolve],
  );

  const reset = useCallback(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
    setPending(false);
    setMessages([buildIntro()]);
  }, [buildIntro]);

  return { messages, pending, send, reset };
}
