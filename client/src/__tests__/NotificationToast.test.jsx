import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import NotificationToast from '../components/Notifications/NotificationToast';

describe('NotificationToast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing when notification is null', () => {
    const { container } = render(<NotificationToast notification={null} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders queued notification with extra count badge and closes on click', () => {
    const onClose = vi.fn();
    render(
      <NotificationToast
        notification={{ id: 1, title: 'Nearby Host', message: 'DJ Nova is nearby!' }}
        queueLength={3}
        onClose={onClose}
      />
    );

    expect(screen.getByText('Nearby Host')).toBeInTheDocument();
    expect(screen.getByText('DJ Nova is nearby!')).toBeInTheDocument();
    expect(screen.getByText('+2 more')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('auto-dismisses after 5 seconds', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <NotificationToast
        notification={{ id: 2, title: 'Nearby Host', message: 'Host 1234 is nearby!' }}
        queueLength={1}
        onClose={onClose}
      />
    );

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
