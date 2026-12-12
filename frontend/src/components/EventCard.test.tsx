import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventCard } from './EventCard';
import { makeEvent } from '../test/utils';

const before = new Date('2030-01-01T00:00:00.000Z');

describe('EventCard', () => {
  it('shows the event details', () => {
    render(<EventCard event={makeEvent()} now={before} onBook={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Jazz Night' })).toBeInTheDocument();
    expect(screen.getByText('Blue Hall')).toBeInTheDocument();
    expect(screen.getByText('concert')).toBeInTheDocument();
    expect(screen.getByText('$25.50')).toBeInTheDocument();
    expect(screen.getByText(/10 seats left/i)).toBeInTheDocument();
  });

  it('enables Book and calls onBook with the event', async () => {
    const onBook = vi.fn();
    const event = makeEvent();
    render(<EventCard event={event} now={before} onBook={onBook} />);
    await userEvent.click(screen.getByRole('button', { name: /book/i }));
    expect(onBook).toHaveBeenCalledWith(event);
  });

  it('disables Book and says "Sold out" when no seats remain', () => {
    render(<EventCard event={makeEvent({ seatsAvailable: 0 })} now={before} onBook={() => {}} />);
    expect(screen.getByRole('button', { name: /book/i })).toBeDisabled();
    expect(screen.getAllByText(/sold out/i).length).toBeGreaterThan(0);
  });

  it('disables Book and says "Started" once the event has begun', () => {
    render(<EventCard event={makeEvent()} now={new Date('2030-06-01T19:00:00.000Z')} onBook={() => {}} />);
    expect(screen.getByRole('button', { name: /book/i })).toBeDisabled();
    expect(screen.getAllByText(/already started/i).length).toBeGreaterThan(0);
  });

  it('warns when only a few seats are left', () => {
    render(<EventCard event={makeEvent({ seatsAvailable: 3 })} now={before} onBook={() => {}} />);
    expect(screen.getByText(/only 3 seats left/i)).toBeInTheDocument();
  });
});
