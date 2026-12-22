import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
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

  it('defaults to the Map tab first and switches cleanly to Session and back', () => {
    render(<App />);

    const nav = screen.getByRole('navigation');
    const navButtons = within(nav).getAllByRole('button');
    expect(navButtons.map((btn) => btn.textContent?.trim())).toEqual(['Map', 'Session']);

    const [mapButton, sessionButton] = navButtons;
    const mapPanel = screen.getByTestId('map-tab-panel');
    const sessionPanel = screen.getByTestId('session-tab-panel');

    // Map is active by default
    expect(mapButton).toHaveAttribute('aria-current', 'page');
    expect(sessionButton).not.toHaveAttribute('aria-current');
    expect(mapPanel).toHaveClass('opacity-100', 'z-10');
    expect(mapPanel).not.toHaveClass('pointer-events-none');
    expect(sessionPanel).toHaveClass('opacity-0', 'z-0', 'pointer-events-none');

    // Switch to Session tab
    fireEvent.click(sessionButton);
    expect(sessionButton).toHaveAttribute('aria-current', 'page');
    expect(mapButton).not.toHaveAttribute('aria-current');
    expect(sessionPanel).toHaveClass('opacity-100', 'z-10');
    expect(sessionPanel).not.toHaveClass('pointer-events-none');
    expect(mapPanel).toHaveClass('opacity-0', 'z-0', 'pointer-events-none');

    // Switch back to Map tab
    fireEvent.click(mapButton);
    expect(mapButton).toHaveAttribute('aria-current', 'page');
    expect(sessionButton).not.toHaveAttribute('aria-current');
    expect(mapPanel).toHaveClass('opacity-100', 'z-10');
    expect(mapPanel).not.toHaveClass('pointer-events-none');
    expect(sessionPanel).toHaveClass('opacity-0', 'z-0', 'pointer-events-none');
  });
});
