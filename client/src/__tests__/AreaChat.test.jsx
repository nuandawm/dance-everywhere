import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AreaChat from '../components/Chat/AreaChat';

describe('AreaChat', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('shows locked state when no sessions are in range', () => {
    render(<AreaChat eligibleSessions={[]} totalActiveHosts={3} />);

    expect(screen.getByText('Session Chat Locked')).toBeInTheDocument();
    expect(screen.getByText(/3 active host sessions on the map/i)).toBeInTheDocument();
  });

  it('switches between overlapping eligible Host sessions and renders nicknames/avatars', () => {
    const onSelectSession = vi.fn();
    const sessions = [
      { id: 'host-aaaa', hostName: 'Elena', hostAvatar: '💃', rangeMeters: 500, danceStyles: ['Salsa'], skillLevel: 'all' },
      { id: 'host-bbbb', hostName: 'Marcus', hostAvatar: '🕺', rangeMeters: 300, danceStyles: ['Breaking'], skillLevel: 'advanced' },
    ];
    const messages = [
      {
        id: 'm1',
        sessionId: 'host-aaaa',
        senderId: 'u1',
        senderName: 'Elena',
        senderAvatar: '💃',
        isHostSender: true,
        isMe: false,
        text: 'Welcome dancers!',
        timestamp: new Date('2026-01-01T12:00:00Z'),
      },
    ];

    render(
      <AreaChat
        eligibleSessions={sessions}
        selectedSessionId="host-aaaa"
        onSelectSession={onSelectSession}
        messages={messages}
        onSendMessage={vi.fn()}
      />
    );

    expect(screen.getByText('2 sessions in range')).toBeInTheDocument();
    expect(screen.getByText('Welcome dancers!')).toBeInTheDocument();
    expect(screen.getByText('Elena')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Marcus/i }));
    expect(onSelectSession).toHaveBeenCalledWith('host-bbbb');
  });

  it('allows sending messages, blocking a sender, and reporting a message', () => {
    const onSendMessage = vi.fn();
    const onBlockSender = vi.fn();
    const onReport = vi.fn();

    render(
      <AreaChat
        eligibleSessions={[{ id: 'host-aaaa', hostName: 'Elena', rangeMeters: 500 }]}
        selectedSessionId="host-aaaa"
        messages={[
          {
            id: 'm1',
            sessionId: 'host-aaaa',
            senderId: 'sender-99',
            senderName: 'Alex',
            isHostSender: false,
            isMe: false,
            text: 'Hey everyone!',
            timestamp: new Date('2026-01-01T12:00:00Z'),
          },
        ]}
        onSendMessage={onSendMessage}
        onBlockSender={onBlockSender}
        onReport={onReport}
      />
    );

    const input = screen.getByPlaceholderText('Type a message...');
    fireEvent.change(input, { target: { value: 'On my way!' } });
    fireEvent.submit(input.closest('form'));
    expect(onSendMessage).toHaveBeenCalledWith('On my way!');

    fireEvent.click(screen.getByRole('button', { name: 'Block Alex' }));
    expect(onBlockSender).toHaveBeenCalledWith('sender-99');

    fireEvent.click(screen.getByRole('button', { name: 'Report message from Alex' }));
    expect(onReport).toHaveBeenCalledWith({
      targetType: 'message',
      targetId: 'm1',
      sessionId: 'host-aaaa',
      label: 'Alex: Hey everyone!',
    });
  });
});
