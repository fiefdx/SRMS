import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../hooks/useApp';
import useChat from '../hooks/useChat';
import ChatBubble from './ChatBubble';
import api from '../services/api';
import { askAssistant, assistantIntro } from '../services/aiAssistant';
import { RESTAURANT_INFO } from '../data/aiKnowledgeBase';

/**
 * Pop-up assistant window (no separate page): a fixed panel above the floating chat button.
 *
 * Answers come from POST /api/ai/ask, which reads the live menu, order and booking tables. The panel
 * itself is unchanged from Assignment 1 - only where the answer comes from moved.
 *
 * Two things travel with the question: nothing else. The customer's saved dietary preference goes along as
 * `preferences`, because "what do you recommend?" has to be filtered by what this person eats; the server
 * still decides everything else, and an order reference in a question is only answered for its owner.
 *
 * If the API cannot be reached at all, the page falls back to the Assignment 1 rule engine and the bubble
 * says plainly that this answer did not come from the database.
 */
export default function ChatPanel({ onClose }) {
  const { myOrders, menuItems, preferences } = useApp();
  const [question, setQuestion] = useState('');
  const logRef = useRef(null);
  const inputRef = useRef(null);

  const resolve = useCallback(async (text, context) => {
    const dietary = context?.preferences?.dietary ?? [];
    try {
      const answer = await api.post('/ai/ask', {
        question: text,
        ...(dietary.length > 0 ? { preferences: { dietary } } : {}),
      });
      return {
        text: answer.text,
        options: answer.suggestedQuestions ?? [],
        intent: answer.intent,
        // Which tables the answer was read from - shown under the bubble, because "trust me" is not a source.
        source: (answer.sources ?? []).join(', '),
      };
    } catch (error) {
      if (!error.offline) throw error;
      // Offline path: the old local engine, labelled as such rather than passed off as the real thing.
      const local = askAssistant(text, context);
      return {
        ...local,
        source: 'local fallback (API unreachable)',
        degraded: 'Answered by the rules built into the page because the API could not be reached.',
      };
    }
  }, []);
  const intro = useMemo(() => assistantIntro(), []);
  const { messages, pending, send, reset } = useChat({ intro, resolve });

  // Context handed to the assistant engine: live menu, this customer's orders and saved preferences.
  const context = { menuItems, orders: myOrders, preferences };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending]);

  const handleSubmit = (event) => {
    event.preventDefault();
    send(question, context);
    setQuestion('');
  };

  return (
    <section className="chat-panel" id="chat-panel" role="dialog" aria-label="AI Assistant">
      <div className="chat-panel-head">
        <h2>AI Assistant</h2>
        <div className="btn-row">
          <button className="btn small ghost" onClick={reset} title="Start a new conversation">
            New
          </button>
          <button className="chat-close" onClick={onClose} aria-label="Close the assistant" title="Close">
            ✕
          </button>
        </div>
      </div>

      <p className="chat-panel-sub small muted">
        Answers read the live menu, your orders and your saved preferences through the API.
      </p>

      <div className="chat-log" ref={logRef}>
        {messages.map((message) => (
          <ChatBubble
            key={message.id}
            message={message}
            disabled={pending}
            onSelect={(question) => send(question, context)}
          />
        ))}
        {pending && <ChatBubble message={{ id: 'pending', role: 'typing', text: '…' }} />}
      </div>

      <form className="chat-input" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          className="input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about specials, allergens, a budget…"
          aria-label="Ask the AI assistant"
        />
        <button className="btn primary" type="submit" disabled={pending || question.trim().length === 0}>
          Ask
        </button>
      </form>

      <p className="chat-disclaimer small muted">{RESTAURANT_INFO.disclaimer}</p>
    </section>
  );
}
