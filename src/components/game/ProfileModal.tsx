'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, LogIn, LogOut, BadgeCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { usePlayerStore } from '@/stores/playerStore';
import { signInWithDiscord, signOut } from '@/lib/auth/sign-in';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ThemePicker } from './ThemePicker';
import { PlayerStats } from '@/components/stats/PlayerStats';
import { SECTION_LABEL } from '@/lib/label';

interface ProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProfileModal({ open, onOpenChange }: ProfileModalProps) {
  const { player, updatePlayer, linkedAs } = usePlayerStore();

  const [displayName, setDisplayName] = useState(player?.display_name ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Identity resolves after first render, so the useState initializer above
  // sees a null player. Without this the name field opens blank. (Seen live
  // after a claim-code swap.) Synced during render rather than in an
  // effect, so the blank field never paints for a frame
  // (react-hooks/set-state-in-effect). Null while closed, so reopening with the
  // same name still resets the field.
  const nameSyncKey = open ? (player?.display_name ?? '') : null;
  const [syncedNameKey, setSyncedNameKey] = useState(nameSyncKey);
  if (nameSyncKey !== syncedNameKey) {
    setSyncedNameKey(nameSyncKey);
    if (nameSyncKey !== null) setDisplayName(nameSyncKey);
  }

  // Only reachable on the mock (anonymous play), since the live app signs
  // everyone in at the wall; kept so the mock can still exercise linking.
  async function handleDiscordSignIn() {
    setIsSigningIn(true);
    await signInWithDiscord();
    setIsSigningIn(false);
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    await signOut();
    // Only a failure gets here; success is already loading the sign-in wall.
    setIsSigningOut(false);
  }

  async function handleSave() {
    if (!player) return;
    if (!displayName.trim()) {
      toast.error('Display name cannot be empty.');
      return;
    }

    setIsSaving(true);
    try {
      const supabase = createClient();

      // Persist to DB
      const { error: dbError } = await supabase
        .from('players')
        .update({ display_name: displayName.trim() })
        .eq('id', player.id);

      if (dbError) throw dbError;

      // Reflect changes in the store immediately — no page reload needed
      updatePlayer({ display_name: displayName.trim() });
      toast.success('Profile saved.');
      onOpenChange(false);
    } catch (err) {
      console.error('Profile save failed:', err);
      toast.error('Could not save profile. Try again.');
    } finally {
      setIsSaving(false);
    }
  }

  if (!player) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Taller than a 1280×800 window once the stats and badges render, and
          the dialog is centred with no scroll of its own, so its top and its
          badges were cut off. Capped at the viewport, it scrolls instead, with
          the rail's thin scrollbar rather than the bright default. */}
      <DialogContent className="sm:max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent]">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Your Profile</DialogTitle>
          <DialogDescription>
            Update your name. Your friends will see it in the lobby and game.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pt-2">

          {/* Linked players wear their Discord avatar, synced on every load. */}
          <div className="flex flex-col items-center gap-3">
            <PlayerAvatar
              playerId={player.id}
              displayName={displayName || player.display_name}
              avatarUrl={player.avatar_url}
              size="xl"
            />
            {linkedAs && <p className="text-[13px] text-muted-foreground">Photo comes from Discord</p>}
          </div>

          {/* Display name */}
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Display Name</Label>
            <Input
              id="profile-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={32}
              placeholder="How your friends see you"
            />
          </div>

          {/* Theme */}
          <ThemePicker />

          {/* Discord — the identity that is the same on every PC */}
          <div className="space-y-2">
            <p className={SECTION_LABEL}>Discord</p>
            {linkedAs ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <BadgeCheck className="w-4 h-4 text-success" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">Linked as <span className="font-semibold">{linkedAs}</span></span>
                <Button variant="outline" size="sm" onClick={handleSignOut} disabled={isSigningOut}>
                  {isSigningOut ? <Loader2 className="animate-spin" /> : <LogOut strokeWidth={1.75} />}
                  Sign Out
                </Button>
              </div>
            ) : (
              <>
                <Button className="w-full" onClick={handleDiscordSignIn} disabled={isSigningIn}>
                  {isSigningIn
                    ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    : <LogIn className="w-4 h-4 mr-2" strokeWidth={1.75} />}
                  Sign in with Discord
                </Button>
                <p className="text-[13px] text-muted-foreground">
                  Be this player on every PC, stats included.
                </p>
              </>
            )}
          </div>

          {/* Stats */}
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Your Stats</p>
            <PlayerStats playerId={player.id} />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isSaving || !displayName.trim()}>
              {isSaving ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving…</> : 'Save'}
            </Button>
          </div>

        </div>
      </DialogContent>
    </Dialog>
  );
}
