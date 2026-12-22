import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SessionControls from '../components/Session/SessionControls';

describe('SessionControls', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders without a login wall and shows the mandatory pre-share warning', () => {
    render(<SessionControls currentUser={null} onStartSession={vi.fn()} onStopSession={vi.fn()} />);

    expect(screen.getByText(/No login required/i)).toBeInTheDocument();
    expect(screen.getByText(/anyone in the area will be able to locate you on the map/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Hosting/i })).toBeInTheDocument();
  });

  it('passes duration, range, dance attributes, and approximate location toggle on start', () => {
    const onStartSession = vi.fn();
    render(<SessionControls currentUser={null} onStartSession={onStartSession} onStopSession={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Salsa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hip-Hop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Intermediate' }));
    fireEvent.change(screen.getByLabelText(/Spot note/i), { target: { value: 'By the fountain' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Approximate area/i }));

    fireEvent.click(screen.getByRole('button', { name: /Start Hosting/i }));

    expect(onStartSession).toHaveBeenCalledWith(30, 500, {
      danceStyles: ['Salsa', 'Hip-Hop'],
      skillLevel: 'intermediate',
      spotNote: 'By the fountain',
      isApproximateLocation: true,
    });
  });

  it('shows live countdown, extend buttons, active warning, and Stop Sharing when hosting', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));

    const onExtendSession = vi.fn();
    const onStopSession = vi.fn();
    const currentUser = {
      id: 'host-1234',
      hostName: 'DJ Nova',
      hostAvatar: '🎧',
      rangeMeters: 500,
      danceStyles: ['Breaking'],
      skillLevel: 'advanced',
      spotNote: 'Smooth plaza floor',
      isApproximateLocation: true,
      endTime: new Date('2026-01-01T12:10:00Z'),
    };

    render(
      <SessionControls
        currentUser={currentUser}
        onStartSession={vi.fn()}
        onExtendSession={onExtendSession}
        onStopSession={onStopSession}
      />
    );

    expect(screen.getByText('10:00')).toBeInTheDocument();
    expect(screen.getByText(/Location sharing is active/i)).toBeInTheDocument();
    expect(screen.getByText(/Approximate area/i)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('09:55')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    expect(onExtendSession).toHaveBeenCalledWith(15);

    fireEvent.click(screen.getByRole('button', { name: /Stop Sharing/i }));
    expect(onStopSession).toHaveBeenCalledTimes(1);
  });
});
