import React, { useState, useEffect, useRef } from 'react';
import { Send } from 'lucide-react';
import Button from '../common/Button';
import Avatar from '../common/Avatar';

export default function ChatPanel({ messages = [], onSendMessage, currentUser }) {
  const [inputText, setInputText] = useState('');
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    onSendMessage(inputText.trim());
    setInputText('');
  };

  return (
    <div className="h-full flex flex-col bg-bg-card text-text-main">
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <p className="px-2 py-8 text-xs leading-5 text-text-muted">
            No messages yet. Anything you send here is visible to everyone in this workspace.
          </p>
        ) : (
          <ul className="space-y-3">
            {messages.map((m, idx) => {
              const isMe = m.sender?.id === currentUser?.id;
              const prev = messages[idx - 1];
              const grouped = prev && prev.sender?.id === m.sender?.id;
              return (
                <li key={m.id || idx} className={`flex gap-2.5 ${grouped ? '-mt-2' : ''}`}>
                  <div className="w-6 shrink-0">
                    {!grouped && <Avatar id={m.sender?.id} name={m.sender?.name} src={m.sender?.avatarUrl} size="sm" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    {!grouped && (
                      <div className="flex items-baseline gap-2 mb-0.5">
                        <span className={`text-xs font-medium ${isMe ? 'text-accent-fg' : 'text-text-main'}`}>
                          {isMe ? 'You' : m.sender?.name}
                        </span>
                        <span className="font-mono text-2xs text-text-faint">
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    )}
                    <p className="text-[13px] leading-5 text-text-main break-words whitespace-pre-wrap">{m.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="p-3 border-t border-border flex items-center gap-2">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Message the workspace…"
          aria-label="Chat message"
          className="flex-1 min-w-0 h-8 rounded-[3px] bg-bg-editor border border-border px-2.5 text-[13px] text-text-main placeholder:text-text-faint focus:outline-none focus:border-accent"
        />
        <Button type="submit" size="sm" variant="secondary" icon={Send} disabled={!inputText.trim()} title="Send">
          <span className="sr-only">Send</span>
        </Button>
      </form>
    </div>
  );
}
