'use client';

import { RetryButton } from '@/components/layout/LoadError';
import { StatusPage } from '@/components/layout/StatusPage';

interface WaitingForApprovalProps {
  /** The Discord name this browser is signed in as. */
  name: string;
  /** Asks the database again whether this login is on the friends list. */
  onCheck: () => Promise<void>;
}

/**
 * Signed in with Discord, but not on the friends list yet. The database refuses
 * everything for this login, so no page below has anything to show.
 */
export function WaitingForApproval({ name, onCheck }: WaitingForApprovalProps) {
  return (
    <StatusPage
      pill="Almost In"
      tone="primary"
      title="Waiting For Approval"
      actions={
        <RetryButton
          variant="default"
          size="lg"
          className="w-full"
          onRetry={onCheck}
          label="Check Again"
          pendingLabel="Checking…"
        />
      }
    >
      You&apos;re signed in as <span className="font-semibold text-foreground">{name}</span>. Ask Ryann to let
      you in, then check again.
    </StatusPage>
  );
}
