import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../App';

vi.mock('../components/Map/MapView', () => ({
  default: () => <div data-testid="map-view-stub" />,
}));

vi.mock('../services/sessionService', () => ({
  sessionService: {
    getConnectionStatus: () => 'connected',
    getGuestProfile: () => ({ nickname: '', avatar: '' }),
    on: vi.fn(),
    off: vi.fn(),
    requestSessionMessages: vi.fn(),
    updateLocation: vi.fn(),
    reconnect: vi.fn(),
    startSession: vi.fn(),
    stopSession: vi.fn(),
    extendSession: vi.fn(),
    sendMessage: vi.fn(),
    updateGuestProfile: vi.fn(),
    resetGuestProfile: vi.fn(),
    reportContent: vi.fn(),
  },
}));

describe('App responsive layout', () => {
  it('makes the session tab scrollable without letting the footer overlap it', () => {
    render(<App />);

    const sessionPanel = screen.getByTestId('session-tab-panel');
    expect(sessionPanel).toHaveClass('overflow-y-auto', 'overscroll-contain');

    const main = sessionPanel.closest('main');
    expect(main).toHaveClass('min-h-0');

    const nav = screen.getByRole('navigation');
    expect(nav).toHaveClass('shrink-0');
  });

  it('allows the header and its control icons to wrap cleanly on narrow mobile screens', () => {
    render(<App />);

    const header = screen.getByRole('banner');
    expect(header).toHaveClass('flex-wrap', 'shrink-0');

    const profileButton = screen.getByRole('button', { name: 'Edit guest profile' });
    const soundButton = screen.getByRole('button', { name: /proximity alert/i });
    const statusIndicator = screen.getByLabelText('Connected to server');

    expect(profileButton).toBeInTheDocument();
    expect(soundButton).toBeInTheDocument();
    expect(statusIndicator).toBeInTheDocument();

    const controlsGroup = profileButton.parentElement;
    expect(controlsGroup).toHaveClass('flex-wrap');
  });
});
